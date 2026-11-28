// Copy text, falling back to a hidden textarea where the Clipboard API is
// missing (plain http on a LAN address) or refused.
export async function copyText(text: string | Promise<string>): Promise<void> {
  try {
    if (typeof text !== "string" && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      // Passing the promise keeps the user gesture alive in Safari while the text loads.
      await navigator.clipboard.write([
        new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) }),
      ]);
      return;
    }
    await navigator.clipboard.writeText(await text);
  } catch {
    legacyCopy(await text);
  }
}

function legacyCopy(text: string) {
  const el = document.createElement("textarea");
  el.value = text;
  el.setAttribute("readonly", "");
  el.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  document.body.appendChild(el);
  el.select();
  const ok = document.execCommand("copy");
  el.remove();
  if (!ok) throw new Error("copy failed");
}
