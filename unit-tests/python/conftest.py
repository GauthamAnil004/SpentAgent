"""Backend unit tests. Loads api/schemas.py and api/auth_routes.py from the project;
the database module is replaced by a stub so no database or network is needed."""
import os, sys, types

ROOT = os.environ.get("BACKEND_DIR") or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
STUBS = types.ModuleType("db"); STUBS.__path__ = []
DBMOD = types.ModuleType("db.database")
def _no_db():
    raise RuntimeError("no database in unit tests")
DBMOD.get_connection = _no_db
sys.modules.setdefault("db", STUBS)
sys.modules["db.database"] = DBMOD
sys.path.insert(0, ROOT)
