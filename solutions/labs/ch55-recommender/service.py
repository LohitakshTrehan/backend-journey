"""Chapter 55's recommendation service, in FastAPI. Complete.

    ARTIFACTS=artifacts STORE=store.db uv run python service.py   # serves on 127.0.0.1:8054

GET /recommendations/{user_id}?k=10 answers from the store and the models; POST /ratings records a
rating, so the next answer sees it; GET /drift compares the logged requests with training.
"""

import os
import time
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Path, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

import store
from drift import report
from serve import WATCHED, load_artifacts, recommend_for


LARGEST = 2**63 - 1  # what SQLite's INTEGER holds: a larger number would fail in the query, a 500
Whole = Annotated[int, Field(ge=0, le=LARGEST)]


class Rating(BaseModel):
    user: Whole
    item: Whole
    rating: int = Field(ge=1, le=5)
    time: Whole | None = None


def create_app(artifacts, store_path, clock=time.time):
    """The service, over loaded or saved artifacts and a store file. clock gives the time, so tests
    can fix it."""
    art = load_artifacts(artifacts) if isinstance(artifacts, (str, os.PathLike)) else artifacts
    app = FastAPI(title="Chapter 55 recommender")

    @app.exception_handler(RequestValidationError)
    def invalid(request, exc):
        """A 422 that says what's wrong and where. FastAPI's own repeats the input too, and a NaN or
        half a character in it can't be written as JSON, so the error would become a 500."""
        return JSONResponse({"detail": [{k: e[k] for k in ("type", "loc", "msg")} for e in exc.errors()]}, 422)

    def connection():
        conn = store.connect(store_path)
        try:
            yield conn
        finally:
            conn.close()

    @app.get("/health")
    def health():
        return {"status": "ok", "model": art.name}

    @app.get("/recommendations/{user_id}")
    def recommendations(user_id: Annotated[int, Path(ge=0, le=LARGEST)], k: int = Query(10, ge=1, le=100),
                        conn=Depends(connection)):
        try:
            items = recommend_for(conn, art, user_id, k, int(clock()))
        except KeyError:
            if store.read_user(conn, user_id) is not None:
                raise  # some other missing key: a bug, not a user we don't know
            raise HTTPException(404, {"code": "unknown_user"}) from None
        return {"user": user_id, "model": art.name, "items": items}

    @app.post("/ratings", status_code=201)
    def ratings(body: Rating, conn=Depends(connection)):
        now = int(clock())
        if body.time is not None and body.time > now:
            raise HTTPException(422, {"code": "future_time", "detail": "a rating can't come from the future"})
        try:
            user, item = store.record_rating(conn, body.user, body.item, body.rating,
                                             body.time if body.time is not None else now)
        except KeyError:
            if store.read_user(conn, body.user) is None:
                raise HTTPException(404, {"code": "unknown_user"}) from None
            if store.read_item(conn, body.item) is None:
                raise HTTPException(404, {"code": "unknown_movie"}) from None
            raise
        except ValueError as e:
            raise HTTPException(409, {"code": "already_rated", "detail": str(e)}) from None
        return {"user_count": user.count, "item_count": item.count}

    @app.get("/drift")
    def drift(since: Annotated[int, Query(ge=0, le=LARGEST)] = 0, conn=Depends(connection)):
        return report(art.reference, store.served_values(conn, WATCHED, since))

    return app


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(create_app(os.environ.get("ARTIFACTS", "artifacts"), os.environ.get("STORE", "store.db")),
                host="127.0.0.1", port=int(os.environ.get("PORT", "8054")))
