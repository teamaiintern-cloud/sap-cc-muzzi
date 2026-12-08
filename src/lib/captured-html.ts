// Captured pages include <script> blocks. React refuses to run those while
// rendering a component and logs an error that flashes the dev overlay during
// client navigations. The browser also does not execute scripts inserted as
// HTML, so dropping them does not change what the page can run.
export function capturedHtml(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    // `\b` also matches the hyphen in an existing `data-shadowrootmode`,
    // which renamed it to `data-data-shadowrootmode` and left the masthead
    // unstyled. Only prefix the original declarative attribute.
    .replace(/(^|[^-\w])shadowrootmode=/gi, "$1data-shadowrootmode=")
    // Captured CSS hides `.captured-body:not(.appear)` until SAP's own script
    // adds `appear`. That script is stripped, so the page stayed blank.
    .replace(/class=(["'])([^"']*\bcaptured-body\b[^"']*)\1/g, (match, quote, classes) => {
      if (/(^|\s)appear(\s|$)/.test(classes)) return match;
      return `class=${quote}${classes.trim()} appear${quote}`;
    });
}
