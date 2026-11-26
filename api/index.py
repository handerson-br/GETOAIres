# Entrada para Vercel (Python serverless). ATENÇÃO: SQLite em Vercel é efêmero (/tmp).
# Para produção, troque app/db.py por Postgres/Turso (um schema/banco por tenant) e defina SECRET_KEY.
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ.setdefault("GETOAIRES_DATA", "/tmp/getoaires")
from app.main import app  # noqa
