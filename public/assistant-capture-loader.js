(() => {
  if (window.top !== window || document.getElementById("sap-ai-capture-frame")) return;

  const assistantFrame = document.createElement("iframe");
  assistantFrame.id = "sap-ai-capture-frame";
  assistantFrame.title = "SAP website assistant";
  assistantFrame.src = "/assistant-embed";
  assistantFrame.setAttribute("allow", "clipboard-read; clipboard-write");
  Object.assign(assistantFrame.style, {
    position: "fixed",
    right: "0",
    bottom: "96px",
    width: "220px",
    height: "84px",
    border: "0",
    background: "transparent",
    zIndex: "1400",
    overflow: "hidden",
  });
  document.body.appendChild(assistantFrame);

  const safePath = (value) => {
    if (
      typeof value !== "string" ||
      value.length > 300 ||
      !value.startsWith("/") ||
      value.startsWith("//") ||
      /[?#\\\x00-\x1f\x7f]/.test(value) ||
      !/^\/[A-Za-z0-9._~/%+\-]*$/.test(value)
    ) {
      return null;
    }
    for (const segment of value.split("/").filter(Boolean)) {
      let decoded;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        return null;
      }
      if (decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) {
        return null;
      }
    }
    return value.replace(/\/$/, "") || "/";
  };

  const send = (data) => {
    assistantFrame.contentWindow?.postMessage(data, window.location.origin);
  };

  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin || event.source !== assistantFrame.contentWindow) return;
    const data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "sap-assistant-size") {
      assistantFrame.style.width = data.open ? "420px" : "220px";
      assistantFrame.style.height = data.open ? "680px" : "84px";
      assistantFrame.style.bottom = data.open ? "16px" : "96px";
      return;
    }

    if (data.type === "sap-assistant-navigate") {
      const path = safePath(data.path);
      if (!path) return;
      const anchor =
        typeof data.anchor === "string" && /^[A-Za-z0-9][A-Za-z0-9._:\-]{0,199}$/.test(data.anchor)
          ? data.anchor
          : null;
      if (path === safePath(window.location.pathname)) {
        if (anchor) {
          document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      } else {
        window.location.assign(path + (anchor ? `#${anchor}` : ""));
      }
    }
  });

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const hiddenAskJoule = target.closest("#askJouleProxy");
    const jouleAction = target.closest('[data-contact-action="joule"]');
    const advisor = target.closest(".advisor");
    const footerJoule = advisor?.textContent?.trim() === "Ask Joule";
    if (hiddenAskJoule || jouleAction || footerJoule) {
      event.preventDefault();
      send({ type: "sap-assistant-open" });
    }
  });
})();
