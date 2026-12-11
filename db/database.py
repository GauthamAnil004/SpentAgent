import os
import threading
import time

import psycopg2
from psycopg2 import extensions
from psycopg2.extras import RealDictCursor
from psycopg2.pool import ThreadedConnectionPool

# One shared pool per process instead of a new connection per request.
# DB_POOL_MAX caps open connections; a request that finds every connection
# busy waits up to DB_POOL_TIMEOUT seconds for one instead of failing.
POOL_MIN = int(os.getenv("DB_POOL_MIN", "1"))
POOL_MAX = int(os.getenv("DB_POOL_MAX", "10"))
POOL_TIMEOUT = float(os.getenv("DB_POOL_TIMEOUT", "30"))
# Neon/Postgres drops idle connections, so one idle longer than this is
# pinged before reuse and replaced if it is dead.
IDLE_PING_SECONDS = 60

_pool = None
_pool_lock = threading.Lock()
_slots = threading.BoundedSemaphore(POOL_MAX)
_last_used = {}


def _database_url():
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        raise ValueError("DATABASE_URL environment variable is not set.")
    if db_url.startswith("postgres://"):
        db_url = db_url.replace("postgres://", "postgresql://", 1)
    return db_url


def _get_pool():
    global _pool
    if _pool is None:
        with _pool_lock:
            if _pool is None:
                _pool = ThreadedConnectionPool(
                    POOL_MIN, POOL_MAX, _database_url(),
                    cursor_factory=RealDictCursor,
                    keepalives=1, keepalives_idle=30, keepalives_interval=10, keepalives_count=3,
                )
    return _pool


def _discard(pool, conn):
    _last_used.pop(id(conn), None)
    pool.putconn(conn, close=True)


def _checkout(pool):
    conn = pool.getconn()
    idle = time.monotonic() - _last_used.get(id(conn), 0)
    if conn.closed or idle > IDLE_PING_SECONDS:
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
            conn.rollback()
        except psycopg2.Error:
            _discard(pool, conn)
            conn = pool.getconn()
    return conn


class PooledConnection:
    """A connection borrowed from the pool.

    Use it as ``with get_connection() as conn:``. Leaving the block commits
    (or rolls back if an exception escaped) and returns the connection to the
    pool. ``close()`` also returns it, so ``conn = get_connection(); ...;
    conn.close()`` keeps working. Everything else is delegated to the
    underlying psycopg2 connection.
    """

    def __init__(self, pool, conn):
        self._pool = pool
        self._conn = conn

    def __getattr__(self, name):
        return getattr(self._conn, name)

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        try:
            if self._conn is not None and not self._conn.closed:
                if exc_type is None:
                    self._conn.commit()
                else:
                    self._conn.rollback()
        finally:
            self.close()

    def close(self):
        conn, self._conn = self._conn, None
        if conn is None:
            return
        try:
            broken = bool(conn.closed)
            if not broken and conn.get_transaction_status() != extensions.TRANSACTION_STATUS_IDLE:
                try:
                    conn.rollback()
                except psycopg2.Error:
                    broken = True
            if broken:
                _discard(self._pool, conn)
            else:
                _last_used[id(conn)] = time.monotonic()
                self._pool.putconn(conn)
        finally:
            _slots.release()

    def __del__(self):
        # Safety net: a connection that was never closed still goes back to the pool.
        if self.__dict__.get("_conn") is not None:
            self.close()


def get_connection():
    if not _slots.acquire(timeout=POOL_TIMEOUT):
        raise TimeoutError("Timed out waiting for a free database connection.")
    try:
        pool = _get_pool()
        return PooledConnection(pool, _checkout(pool))
    except BaseException:
        _slots.release()
        raise


def close_pool():
    global _pool
    with _pool_lock:
        if _pool is not None:
            _pool.closeall()
            _pool = None
            _last_used.clear()


def init_db():
    try:
        with get_connection() as conn, conn.cursor() as cursor:
            # Users table (must exist before child tables that reference users.id)
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS users (
                    id SERIAL PRIMARY KEY,
                    name VARCHAR(255) NOT NULL,
                    email VARCHAR(255) UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            """)

            # OTPs table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS otps (
                    id SERIAL PRIMARY KEY,
                    email VARCHAR(255) NOT NULL,
                    otp_code VARCHAR(20) NOT NULL,
                    expiry TIMESTAMP NOT NULL,
                    used INTEGER DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            """)

            # Personal expenses table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS personal_expenses (
                    id SERIAL PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    amount DOUBLE PRECISION NOT NULL,
                    category VARCHAR(255) NOT NULL,
                    description TEXT,
                    date VARCHAR(50) NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            """)

            # Friend ledger table
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS friend_ledger (
                    id SERIAL PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    friend_name VARCHAR(255) NOT NULL,
                    amount DOUBLE PRECISION NOT NULL,
                    type VARCHAR(50) NOT NULL,
                    description TEXT,
                    date VARCHAR(50) NOT NULL,
                    expected_return_date VARCHAR(50),
                    status VARCHAR(50) DEFAULT 'pending',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            """)
        print("Postgres database initialized successfully.")
    except Exception as e:
        print(f"Warning: Database initialization skipped or failed: {e}")
