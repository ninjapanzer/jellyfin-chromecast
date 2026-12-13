import { describe, beforeEach, afterEach, test, expect, vi } from 'vitest';
import { AppStatus } from '../../types/appStatus';
import { DocumentManager } from '../documentManager';

// documentManager registers a load listener on document when imported.
vi.hoisted(() => {
    globalThis.document = {
        addEventListener: (): void => undefined,
        body: { className: '' }
    } as unknown as Document;
});

// Item lookup for DisplayContent; each test resolves it when it chooses.
let resolveItem: (item: object) => void;

vi.mock('@jellyfin/sdk/lib/utils/api', () => ({
    getItemsApi: vi.fn(),
    getUserLibraryApi: (): object => ({
        getItem: (): Promise<{ data: object }> =>
            new Promise((resolve) => {
                resolveItem = (item: object): void => resolve({ data: item });
            })
    })
}));

// helpers imports playbackManager -> maincontroller, which wires the CAF player at load.
// documentManager only uses these in the setters stubbed out below.
vi.mock('../../helpers', () => ({
    parseISO8601Date: vi.fn(),
    TicksPerSecond: 10000000,
    ticksToSeconds: vi.fn()
}));

vi.mock('../codecSupportHelper', () => ({
    hasVideoSupport: (): boolean => true
}));

// showItem only needs these to resolve; the race is about when it sets the app status.
const domHelpers = [
    'clearBackdropInterval',
    'getWaitingBackdropUrl',
    'getPrimaryImageUrl',
    'getLogoUrl',
    'setWaitingBackdrop',
    'setDetailImage',
    'setLogo',
    'setOverview',
    'setGenres',
    'setDisplayName',
    'setMiscInfo',
    'setRating',
    'setPlayedIndicator',
    'setHasPlayedPercentage',
    'setPlayedPercentage'
];

const flush = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve();
    }
};

describe('DisplayContent racing playback start', () => {
    beforeEach(() => {
        vi.stubGlobal('document', { body: { className: '' } });
        vi.stubGlobal(
            'requestAnimationFrame',
            (render: FrameRequestCallback): number => {
                render(0);

                return 0;
            }
        );

        for (const name of domHelpers) {
            vi.spyOn(
                DocumentManager as unknown as Record<string, () => unknown>,
                name
            ).mockResolvedValue(null);
        }

        DocumentManager.setAppStatus(AppStatus.Waiting);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    test('shows details when nothing starts playing meanwhile', async () => {
        const pending = DocumentManager.showItemId('item');

        resolveItem({ Id: 'item', Name: 'A film' });
        await pending;
        await flush();

        expect(DocumentManager.getAppStatus()).toBe(AppStatus.Details);
    });

    test('does not hide the video when playback starts before the item lookup resolves', async () => {
        // commandHandler.displayContentHandler checked isIdle() here and passed.
        const pending = DocumentManager.showItemId('item');

        // The user taps Play; the receiver loads and starts the video.
        DocumentManager.setAppStatus(AppStatus.Backdrop);
        DocumentManager.setAppStatus(AppStatus.PlayingWithControls);

        // The lookup started for DisplayContent finishes afterwards.
        resolveItem({ Id: 'item', Name: 'A film' });
        await pending;
        await flush();

        // .details > #video-player is display: none in jellyfin.css
        expect(DocumentManager.getAppStatus()).toBe(
            AppStatus.PlayingWithControls
        );
        expect(document.body.className).toBe(AppStatus.PlayingWithControls);
    });

    test('does not replace the loading view while playback info is fetched', async () => {
        // The player is still IDLE here, so isIdle() lets DisplayContent through.
        DocumentManager.setAppStatus(AppStatus.Loading);

        const pending = DocumentManager.showItemId('item');

        resolveItem({ Id: 'item', Name: 'A film' });
        await pending;
        await flush();

        expect(DocumentManager.getAppStatus()).toBe(AppStatus.Loading);
    });
});
