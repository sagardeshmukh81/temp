from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_session
from ..schemas import SnapshotIn
from ..serialization import J
from ..services import dashboard as svc

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard")
def dashboard(as_of: Optional[date] = None, s: Session = Depends(get_session)):
    return J(svc.position(s, as_of))


@router.get("/networth/history")
def networth_history(start: Optional[date] = None, end: Optional[date] = None, s: Session = Depends(get_session)):
    return J(svc.networth_history(s, start, end))


@router.get("/snapshots")
def snapshots(s: Session = Depends(get_session)):
    return J(svc.list_snapshots(s))


@router.post("/snapshots")
def create_snapshot(data: SnapshotIn, s: Session = Depends(get_session)):
    return J(svc.create_snapshot(s, data.snapshot_date, data.note), 201)


@router.delete("/snapshots/{snapshot_id}")
def delete_snapshot(snapshot_id: int, s: Session = Depends(get_session)):
    return J(svc.delete_snapshot(s, snapshot_id))
