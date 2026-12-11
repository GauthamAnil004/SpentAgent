from typing import Annotated, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StringConstraints
from db.database import get_connection
from core.agent_orchestrator import llm
from langchain_core.messages import HumanMessage, SystemMessage
from api.auth_routes import get_current_user_id

router = APIRouter()

# Handlers are plain `def`, not `async def`: the database driver and the LLM
# client block, so FastAPI must run them in its worker threads instead of on
# the event loop (where one slow call would stall every other request).

NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
DateStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
PositiveAmount = Annotated[float, Field(gt=0, allow_inf_nan=False)]


class ExpenseIn(BaseModel):
    amount: PositiveAmount
    category: NonBlank
    description: Optional[str] = ""
    date: DateStr


class LedgerEntryIn(BaseModel):
    friend_name: NonBlank
    amount: PositiveAmount
    type: Literal["lent", "borrowed"]
    description: Optional[str] = ""
    date: DateStr
    expected_return_date: Optional[str] = ""


# ─── Personal Finance Tracker ───────────────────────────────────

@router.post("/personal/add-expense")
def add_expense(data: ExpenseIn, user_id: int = Depends(get_current_user_id)):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("""
            INSERT INTO personal_expenses (user_id, amount, category, description, date)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id
        """, (user_id, data.amount, data.category, data.description or "", data.date))
        inserted = cursor.fetchone()
    return {"id": inserted["id"] if inserted else None, "message": "Expense added successfully."}

@router.get("/personal/expenses")
def get_expenses(user_id: int = Depends(get_current_user_id)):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("SELECT * FROM personal_expenses WHERE user_id = %s ORDER BY date DESC", (user_id,))
        rows = cursor.fetchall()
    return {"expenses": [dict(row) for row in rows]}

@router.delete("/personal/expense/{expense_id}")
def delete_expense(expense_id: int, user_id: int = Depends(get_current_user_id)):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("DELETE FROM personal_expenses WHERE id = %s AND user_id = %s RETURNING id", (expense_id, user_id))
        deleted = cursor.fetchone()
    if not deleted:
        raise HTTPException(status_code=404, detail="Expense not found or unauthorized")
    return {"message": "Expense deleted."}

@router.get("/personal/analyze")
def analyze_expenses(user_id: int = Depends(get_current_user_id)):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("SELECT * FROM personal_expenses WHERE user_id = %s ORDER BY date DESC", (user_id,))
        rows = cursor.fetchall()

    if not rows:
        return {"analysis": "No expenses recorded yet. Start adding your expenses to get AI-powered insights!"}

    expenses_text = "\n".join(
        f"- {row['date']}: {row['category']} - ${row['amount']} ({row['description']})"
        for row in rows
    )

    messages = [
        SystemMessage(content="You are a personal finance advisor. Analyze the user's spending and give 3-4 specific, actionable suggestions to improve their financial habits. Be concise and friendly."),
        HumanMessage(content=f"Here are my recent expenses:\n{expenses_text}\n\nGive me specific suggestions to improve my spending.")
    ]
    response = llm.invoke(messages)
    return {"analysis": response.content}

# ─── Friend Ledger ─────────────────────────────────────────────

@router.post("/ledger/add")
def add_ledger_entry(data: LedgerEntryIn, user_id: int = Depends(get_current_user_id)):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("""
            INSERT INTO friend_ledger (user_id, friend_name, amount, type, description, date, expected_return_date, status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            user_id,
            data.friend_name,
            data.amount,
            data.type,
            data.description or "",
            data.date,
            data.expected_return_date or "",
            "pending"
        ))
        inserted = cursor.fetchone()
    return {"id": inserted["id"] if inserted else None, "message": "Ledger entry added successfully."}

@router.get("/ledger/records")
def get_ledger_records(user_id: int = Depends(get_current_user_id)):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("SELECT * FROM friend_ledger WHERE user_id = %s ORDER BY date DESC", (user_id,))
        rows = cursor.fetchall()
    return {"records": [dict(row) for row in rows]}

@router.patch("/ledger/settle/{entry_id}")
def settle_entry(entry_id: int, user_id: int = Depends(get_current_user_id)):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("UPDATE friend_ledger SET status = 'settled' WHERE id = %s AND user_id = %s RETURNING id", (entry_id, user_id))
        settled = cursor.fetchone()
    if not settled:
        raise HTTPException(status_code=404, detail="Ledger entry not found or unauthorized")
    return {"message": "Entry marked as settled."}

@router.delete("/ledger/delete/{entry_id}")
def delete_entry(entry_id: int, user_id: int = Depends(get_current_user_id)):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("DELETE FROM friend_ledger WHERE id = %s AND user_id = %s RETURNING id", (entry_id, user_id))
        deleted = cursor.fetchone()
    if not deleted:
        raise HTTPException(status_code=404, detail="Ledger entry not found or unauthorized")
    return {"message": "Entry deleted."}
