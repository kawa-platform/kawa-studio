import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { FlowWindow } from '@/api/types';

export const WINDOWS: readonly { value: FlowWindow; label: string }[] = [
    { value: '15m', label: 'Last 15 minutes' },
    { value: '1h', label: 'Last hour' },
    { value: '24h', label: 'Last 24 hours' },
    { value: '7d', label: 'Last 7 days' },
    { value: '30d', label: 'Last 30 days' },
];

export const windowLabel = (value: FlowWindow): string => WINDOWS.find((w) => w.value === value)!.label;

export type ViewMode = 'direct' | 'downstream';

/// What the flows page shows, kept in the URL so that a view can be shared. Defaults are left out.
export function useFlowView() {
    const route = useRoute();
    const router = useRouter();

    function param<T>(key: string, fallback: T, parse: (raw: string) => T | undefined) {
        return computed<T>({
            get: () => {
                const raw = route.query[key];
                return (typeof raw === 'string' ? parse(raw) : undefined) ?? fallback;
            },
            set: (value) => {
                const query = { ...route.query };
                if (value === fallback) delete query[key];
                else query[key] = String(value);
                void router.replace({ query });
            },
        });
    }

    /// The chips and how far around them is shown. A change is a step the back button undoes, so it is pushed.
    const shown = computed(() => [...new Set([route.query.show].flat().filter((id): id is string => !!id))]);
    const view = computed<ViewMode>(() => (route.query.view === 'downstream' ? 'downstream' : 'direct'));

    function push(ids: string[], mode: ViewMode): void {
        const query = { ...route.query };
        delete query.show;
        delete query.view;
        if (ids.length) query.show = ids;
        if (mode !== 'direct') query.view = mode;
        void router.push({ query });
    }

    return {
        window: param<FlowWindow>('window', '1h', (raw) => WINDOWS.find((w) => w.value === raw)?.value),
        cluster: param<string>('cluster', '', (raw) => raw),
        shown,
        view,
        add: (id: string): void => {
            if (!shown.value.includes(id)) push([...shown.value, id], view.value);
        },
        remove: (id: string): void => push(shown.value.filter((s) => s !== id), view.value),
        clear: (): void => push([], 'direct'),
        setView: (mode: ViewMode): void => {
            if (mode !== view.value) push(shown.value, mode);
        },
    };
}
