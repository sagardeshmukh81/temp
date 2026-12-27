"""JSON responses that keep decimals exact.

FastAPI's default encoder turns Decimal into float. Routes therefore return
:func:`J`, which serialises Decimal as a string (rounded to 4 dp for transport),
dates as ISO strings and dataclasses as dicts.
"""
from __future__ import annotations

import dataclasses
import json
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from starlette.responses import Response

_Q = Decimal("0.0001")


def encode_decimal(d: Decimal) -> str:
    q = d.quantize(_Q, rounding=ROUND_HALF_UP)
    s = format(q, "f")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _default(o: Any):
    if isinstance(o, Decimal):
        return encode_decimal(o)
    if isinstance(o, (date, datetime)):
        return o.isoformat()
    if dataclasses.is_dataclass(o):
        return dataclasses.asdict(o)
    if isinstance(o, (set, frozenset)):
        return list(o)
    raise TypeError(f"Not JSON serialisable: {type(o)!r}")


def dumps(data: Any) -> str:
    return json.dumps(data, default=_default, ensure_ascii=False)


class DecimalJSONResponse(Response):
    media_type = "application/json"

    def render(self, content: Any) -> bytes:
        return dumps(content).encode("utf-8")


def J(data: Any, status_code: int = 200) -> DecimalJSONResponse:
    return DecimalJSONResponse(content=data, status_code=status_code)
