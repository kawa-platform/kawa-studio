/// A timestamp from the gateway in the browser's locale.
export function formatSeen(iso: string | undefined): string {
    return iso ? new Date(iso).toLocaleString() : '—';
}

/// How long before `now` a timestamp lies, in its largest whole unit.
export function formatAgo(iso: string | undefined, now: string): string {
    if (!iso) return '—';
    const minutes = Math.floor((Date.parse(now) - Date.parse(iso)) / 60_000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
}
