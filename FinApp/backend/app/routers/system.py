import shutil
import tempfile
from pathlib import Path

from fastapi import APIRouter, File, UploadFile
from fastapi.responses import FileResponse

from .. import __version__
from ..config import load_settings
from ..database import SCHEMA_VERSION, get_database
from ..serialization import J
from ..services import backup as svc

router = APIRouter(tags=["system"])


@router.get("/health")
def health():
    return J({"status": "ok", "version": __version__, "schema_version": SCHEMA_VERSION})


@router.get("/backups")
def list_backups():
    return J(svc.list_backups(load_settings().backup_dir))


@router.post("/backups")
def create_backup():
    return J(svc.create_backup(get_database(), load_settings().backup_dir), 201)


@router.get("/backups/download")
def download_current():
    """Creates a fresh backup on the server and streams it to the browser."""
    info = svc.create_backup(get_database(), load_settings().backup_dir, "download")
    path = svc.backup_path(load_settings().backup_dir, info["name"])
    return FileResponse(path, media_type="application/octet-stream", filename=info["name"])


@router.get("/backups/{name}")
def download_backup(name: str):
    path = svc.backup_path(load_settings().backup_dir, name)
    return FileResponse(path, media_type="application/octet-stream", filename=name)


@router.delete("/backups/{name}")
def delete_backup(name: str):
    return J(svc.delete_backup(load_settings().backup_dir, name))


@router.post("/backups/{name}/restore")
def restore_named(name: str):
    settings = load_settings()
    return J(svc.restore(get_database(), settings.backup_dir, svc.backup_path(settings.backup_dir, name)))


@router.post("/restore")
def restore_upload(file: UploadFile = File(...)):
    settings = load_settings()
    tmp = Path(tempfile.mkdtemp()) / "upload.db"
    try:
        with open(tmp, "wb") as out:
            shutil.copyfileobj(file.file, out)
        return J(svc.restore(get_database(), settings.backup_dir, tmp))
    finally:
        shutil.rmtree(tmp.parent, ignore_errors=True)
