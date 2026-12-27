"""Domain errors raised by services; mapped to HTTP responses in main.py."""


class DomainError(Exception):
    status_code = 400

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class NotFound(DomainError):
    status_code = 404


class ValidationFailed(DomainError):
    status_code = 422


class Conflict(DomainError):
    status_code = 409
