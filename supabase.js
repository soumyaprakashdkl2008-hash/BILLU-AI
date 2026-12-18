import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = (process.env.SUPABASE_ANON_KEY || '').trim();

// Shared anonymous client for auth calls.
const baseClient =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

let cachedProviders = null;
let cachedProvidersAt = 0;

/** Return true when Supabase URL and anon key are configured in .env. */
export function isSupabaseEnabled() {
  return Boolean(baseClient);
}

/** Create a user-scoped client so Row-Level Security works with the user's JWT. */
function getScopedClient(accessToken) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  if (!accessToken) return baseClient;
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/** Check which auth providers are enabled in this Supabase project (cached 60s). */
export async function getSupabaseProviderStatus() {
  if (!isSupabaseEnabled()) return null;
  if (cachedProviders && Date.now() - cachedProvidersAt < 60000) {
    return cachedProviders;
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const ext = data?.external || {};
    cachedProviders = {
      email: Boolean(ext.email),
      google: Boolean(ext.google),
      facebook: Boolean(ext.facebook),
      github: Boolean(ext.github),
      microsoft: Boolean(ext.azure),
      apple: Boolean(ext.apple),
    };
    cachedProvidersAt = Date.now();
    return cachedProviders;
  } catch {
    return null;
  }
}

/** Sign in an existing user with Supabase Email/Password Auth. */
export async function supabaseSignIn(email, password) {
  if (!baseClient) return { error: 'Supabase is not configured.' };
  const { data, error } = await baseClient.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message };
  return { user: data.user, session: data.session };
}

/** Register a new user with Supabase Email/Password Auth. */
export async function supabaseSignUp(email, password, name) {
  if (!baseClient) return { error: 'Supabase is not configured.' };
  const { data, error } = await baseClient.auth.signUp({
    email,
    password,
    options: { data: { name: name || email.split('@')[0] } },
  });
  if (error) return { error: error.message };
  return { user: data.user, session: data.session };
}

/** Build a Supabase OAuth authorization URL for social providers. */
export async function getSupabaseOAuthUrl(provider, redirectTo) {
  if (!baseClient) return { error: 'Supabase is not configured.' };
  const sbProvider = provider === 'microsoft' ? 'azure' : provider;
  const { data, error } = await baseClient.auth.signInWithOAuth({
    provider: sbProvider,
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) return { error: error.message };
  return { url: data?.url };
}

/** Verify a Supabase access token and return the Supabase user. */
export async function getSupabaseUser(accessToken) {
  if (!baseClient || !accessToken) return null;
  const { data, error } = await baseClient.auth.getUser(accessToken);
  if (error || !data?.user) return null;
  return data.user;
}

/** Load a user's saved profile from Supabase (returns null if table isn't created yet). */
export async function loadProfileFromSupabase(userId, accessToken) {
  const client = getScopedClient(accessToken);
  if (!client || !accessToken) return null;
  try {
    const { data, error } = await client
      .from('billu_profiles')
      .select('profile')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return null;
    return data?.profile || null;
  } catch {
    return null;
  }
}

/** Sync a user's profile to Supabase asynchronously (fails silently if schema isn't applied yet). */
export async function syncProfileToSupabase(userId, profile, accessToken) {
  const client = getScopedClient(accessToken);
  if (!client || !accessToken) return;
  try {
    const { error } = await client.from('billu_profiles').upsert({
      user_id: userId,
      profile,
      updated_at: new Date().toISOString(),
    });
    if (error && error.code !== 'PGRST205') {
      console.warn('Supabase profile sync skipped:', error.message);
    }
  } catch {
    // keep local profile working even if offline
  }
}

/** Save a chat message to Supabase billu_messages (safe no-op if schema isn't applied). */
export async function saveMessageToSupabase(userId, role, content, accessToken) {
  const client = getScopedClient(accessToken);
  if (!client || !accessToken || !content) return;
  try {
    const { error } = await client.from('billu_messages').insert({
      user_id: userId,
      role,
      content: String(content).slice(0, 12000),
    });
    if (error && error.code !== 'PGRST205') {
      console.warn('Supabase message save skipped:', error.message);
    }
  } catch {
    // ignore transient sync failure
  }
}

/** Load recent chat messages from Supabase billu_messages. */
export async function loadMessagesFromSupabase(userId, accessToken, limit = 30) {
  const client = getScopedClient(accessToken);
  if (!client || !accessToken) return [];
  try {
    const { data, error } = await client
      .from('billu_messages')
      .select('role, content, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data.reverse();
  } catch {
    return [];
  }
}

/** Clear saved chat messages for this user in Supabase. */
export async function clearMessagesInSupabase(userId, accessToken) {
  const client = getScopedClient(accessToken);
  if (!client || !accessToken) return;
  try {
    await client.from('billu_messages').delete().eq('user_id', userId);
  } catch {
    // ignore
  }
}
