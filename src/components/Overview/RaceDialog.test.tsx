// @vitest-environment jsdom
import { act, useEffect, useEffectEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { OverviewPanel } from './OverviewPanel';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@/hooks/useTranslations', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/hooks/useIcon', () => ({ useIcon: () => null }));
vi.mock('@/hooks/useErrorHandler', () => ({ useErrorHandler: () => ({ handleError: vi.fn() }) }));
vi.mock('./PetsSection', () => ({ PetsSection: () => null }));
vi.mock('./DeityDialog', () => ({ DeityDialog: () => null }));
vi.mock('@/contexts/CharacterContext', () => ({
  useCharacterContext: () => ({
    characterId: 'player',
    activeSource: { kind: 'player' },
    character: { race: 'Human', race_id: 6, subrace: 'Human', alignmentValues: { law_chaos: 50, good_evil: 50 } },
    refreshCharacter: vi.fn(),
    refreshAll: vi.fn(),
  }),
}));

// Skip the Blueprint portal and opening animation.
vi.mock('../shared', async importOriginal => ({
  ...await importOriginal<typeof import('../shared')>(),
  ParchmentDialog({ isOpen, onOpened, children, footerActions }: {
    isOpen: boolean; onOpened: () => void; children: ReactNode; footerActions: ReactNode;
  }) {
    const opened = useEffectEvent(onOpened);
    useEffect(() => { if (isOpen) opened(); }, [isOpen]);
    return isOpen ? <section>{children}{footerActions}</section> : null;
  },
}));

it('sends the selected subrace label through Overview even if Human finishes loading late', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const human = Promise.withResolvers<unknown>();
  const sub = (id: number, base_race: number, label: string, name = label) =>
    ({ id, base_race, label, name, ability_adjustments: {} });
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'get_available_races') return [{ id: 21, name: 'Planetouched' }, { id: 4, name: 'Half-Elf' }];
    if (cmd === 'get_subraces_for_race') {
      switch ((args as { raceId: number }).raceId) {
        case 6: return human.promise;
        case 21: return [sub(20, 21, 'Fire_Genasi'), sub(13, 21, 'Aasimar', 'Aasimar (localized)')];
        case 4: return [sub(15, 4, 'HalfElf', 'Half-Elf')];
      }
    }
    return null;
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  const button = (text: string) => {
    const found = Array.from(container.querySelectorAll('button')).find(b => b.textContent === text);
    if (!found) throw new Error('Missing button ' + text);
    return found;
  };
  const open = () => act(async () => {
    const race = Array.from(container.querySelectorAll<HTMLElement>('.editable-row'))
      .find(row => row.textContent === 'Human');
    if (!race) throw new Error('Missing race field');
    race.click();
  });
  const click = (text: string) => act(async () => button(text).click());
  try {
    await act(async () => root.render(<OverviewPanel />));
    await open();
    await click('Planetouched');
    expect(button('race.confirm').disabled).toBe(true);
    await click('Aasimar (localized)');
    await act(async () => human.resolve([sub(17, 6, 'Human')]));
    await click('race.confirm');
    expect(invoke).toHaveBeenCalledWith('change_race', { raceId: 21, subrace: 'Aasimar' });

    await open();
    await click('Half-Elf');
    await click('race.confirm');
    expect(invoke).toHaveBeenCalledWith('change_race', { raceId: 4, subrace: 'HalfElf' });
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
