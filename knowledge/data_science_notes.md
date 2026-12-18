# Data Science Study Notes

## Python & Pandas Basics
- Use `df.head()` and `df.info()` first to inspect column types and missing values.
- Handle missing values with `df.dropna()` or `df.fillna(df['col'].median())` depending on skewness.
- Always split train/test data (`train_test_split`) before fitting scalers or encoders to avoid data leakage.

## Machine Learning Evaluation
- For imbalanced classification (like fraud detection), prefer Precision, Recall, F1-score, and ROC-AUC over raw accuracy.
- Use cross-validation (`cross_val_score`) to get a reliable estimate of model performance.

## Current Project Ideas
- Personal AI study coach (BILLU AI) that remembers weak topics and answers from study notes.
- Customer churn prediction dashboard using logistic regression and random forest.
