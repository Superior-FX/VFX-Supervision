import { useEffect, useRef } from "react";

// Asks before leaving the page while `message` is set: closing or reloading
// the tab gets the browser's own "Leave site?" prompt, and clicking a link
// to another page inside the app (the sidebar, Home, …) gets `message` in a
// confirm box. The app uses a plain BrowserRouter, which has no navigation
// blocker, so in-app links are caught here before React Router sees them.
// Navigation started from code (navigate() in a click handler) isn't
// caught by that — call confirmLeave() before it instead.

// The message of the guard that's up, if any (only one page uses it at a time).
let activeMessage = null;

// For code that navigates without a link: true if it's fine to leave.
export function confirmLeave() {
  return !activeMessage || window.confirm(activeMessage);
}

export function useLeaveGuard(message) {
  const messageRef = useRef(message);
  messageRef.current = message;
  activeMessage = message || null;
  const active = Boolean(message);

  // Clears the guard when the page goes away.
  useEffect(() => () => {
    activeMessage = null;
  }, []);

  useEffect(() => {
    if (!active) return;

    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };

    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (window.confirm(messageRef.current)) return;
      e.preventDefault();
      e.stopPropagation();
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [active]);
}
