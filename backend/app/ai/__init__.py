"""AI assistant package for the SAP website clone.

The public entry points are ``factory.get_provider`` and
``service.AssistantService``.  Provider-specific SDK imports are lazy so the
backend starts (and the test suite runs) without an API key or SDK installed.
"""

from .base import (  # noqa: F401
    AIError,
    AINotConfigured,
    AIProvider,
    AIRateLimited,
    AIResponse,
    AITimeout,
    AIUpstreamError,
    CompletionRequest,
    Message,
    StreamEvent,
    ToolCall,
    Usage,
)
