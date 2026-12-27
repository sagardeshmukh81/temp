"""REST API routers. Routes stay thin: parse input, call a service, return J(...)."""
from fastapi import APIRouter

from . import assets, dashboard, expenses, fixed_deposits, liabilities, planning, reference, reports, system

api_router = APIRouter(prefix="/api")
for module in (system, reference, assets, fixed_deposits, expenses, liabilities, dashboard, planning, reports):
    api_router.include_router(module.router)
