export type Notifier = (title: string, message: string) => void;

/** Push to an ntfy-compatible URL (NTFY_URL, e.g. https://ntfy.sh/<private-topic> or a self-hosted server). No-op when unset. Sends only the card title and outcome. */
export function ntfyNotifier(url = process.env.NTFY_URL): Notifier {
  return (title, message) => {
    if (!url) return;
    fetch(url, { method: "POST", headers: { Title: encodeURIComponent(title) }, body: message }).catch(() => { /* best effort */ });
  };
}
