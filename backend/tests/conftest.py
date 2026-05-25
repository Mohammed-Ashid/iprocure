"""Test environment bootstrap.

Settings are validated at import time and require some env vars, so we populate
safe dummies before any `app.*` module is imported. These tests are pure unit
tests — they never reach OpenAI, Postgres, or Neo4j.
"""

import os

os.environ.setdefault("OPENAI_API_KEY", "sk-test")
os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://test:test@localhost:5432/test"
)
os.environ.setdefault("SIMILARITY_THRESHOLD", "0.25")
