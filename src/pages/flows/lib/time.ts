/// A timestamp from the gateway in the browser's locale.
export function formatSeen(iso: string | undefined): string {
    return iso ? new Date(iso).toLocaleString() : '—';
}
