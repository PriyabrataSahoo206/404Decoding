"""
Optional External FastAPI Backend for MSME Payment Rescue (Render / Railway / Cloud Run)
Provides ML Payment Delay Risk Scoring & Webhook endpoints when deployed externally.
"""
import os
from typing import List, Optional
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

app = FastAPI(title="MSME Payment Rescue External ML & Webhook Server")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class RiskScoreRequest(BaseModel):
    daysOverdue: int = 0
    amount: Optional[float] = None
    poOnInvoice: Optional[str] = None
    poOnOrder: Optional[str] = None
    grnSigned: Optional[bool] = None
    buyerExcuse: Optional[str] = None
    buyerCommunications: List[str] = []


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "msme-payment-rescue-fastapi",
        "gemini_configured": bool(os.environ.get("GEMINI_API_KEY")),
    }


@app.post("/api/ml/risk-score")
def compute_risk_score(req: RiskScoreRequest):
    overdue_pts = min(30, round(req.daysOverdue * 0.75))
    amount_pts = 0
    if req.amount is not None:
        if req.amount >= 500000:
            amount_pts = 15
        elif req.amount >= 200000:
            amount_pts = 11
        elif req.amount >= 50000:
            amount_pts = 7
        elif req.amount > 0:
            amount_pts = 4

    po_pts = 0
    gaps: List[str] = []
    if req.poOnInvoice and req.poOnOrder:
        if req.poOnInvoice.strip().lower() != req.poOnOrder.strip().lower():
            po_pts = 25
            gaps.append(f"PO Mismatch: {req.poOnInvoice} vs {req.poOnOrder}")
    elif req.poOnInvoice and not req.poOnOrder:
        po_pts = 14
        gaps.append("Buyer Purchase Order document missing")
    else:
        po_pts = 14
        gaps.append("Purchase Order document not uploaded")

    grn_pts = 0
    if req.grnSigned is False:
        grn_pts = 20
        gaps.append("Unsigned GRN")
    elif req.grnSigned is None:
        grn_pts = 16
        gaps.append("Signed GRN missing")

    excuse_pts = 10 if req.buyerExcuse else 0
    score = min(100, overdue_pts + amount_pts + po_pts + grn_pts + excuse_pts)
    level = "High" if score >= 60 else ("Medium" if score >= 30 else "Low")
    return {
        "riskScore": score,
        "delayRisk": level,
        "exactEvidenceGaps": gaps,
    }
