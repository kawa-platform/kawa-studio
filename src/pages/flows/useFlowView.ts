import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { FlowWindow } from '@/api/types';
import type { RateUnit } from './lib/rates';

export const WINDOWS: readonly FlowWindow[] = ['15m', '1h', '24h', '7d', '30d'];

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

    const text = (key: string) => param<string>(key, '', (raw) => raw);
    /// Focusing is a step the back button undoes, so it is pushed, in one navigation.
    function focusOn(id: string | null) {
        const query = { ...route.query };
        delete query.focus;
        delete query.hops;
        if (id) query.focus = id;
        void router.push({ query });
    }

    const flag = (key: string, fallback: boolean) =>
        param<boolean>(key, fallback, (raw) => (raw === 'true' ? true : raw === 'false' ? false : undefined));

    return {
        window: param<FlowWindow>('window', '1h', (raw) => WINDOWS.find((w) => w === raw)),
        unit: param<RateUnit>('unit', 'bytes', (raw) => (raw === 'records' || raw === 'bytes' ? raw : undefined)),
        inferred: flag('inferred', true),
        idle: flag('idle', false),
        principal: text('principal'),
        prefix: text('prefix'),
        cluster: text('cluster'),
        topic: text('topic'),
        /// '' while the user has not chosen, which leaves it to the size of the graph.
        view: param<'' | 'topology' | 'lists'>('view', '', (raw) => (raw === 'topology' || raw === 'lists' ? raw : undefined)),
        focus: text('focus'),
        hops: param<number>('hops', 1, (raw) => (/^[0-9]+$/.test(raw) && Number(raw) >= 1 ? Number(raw) : undefined)),
        open: (id: string) => focusOn(id),
        leave: () => focusOn(null),
    };
}
