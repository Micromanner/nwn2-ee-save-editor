import { useState, useRef, useCallback, useEffect } from 'react';
import { Card, Elevation } from '@blueprintjs/core';
import { T } from '../theme';

interface SplitPaneProps {
  toolbar: React.ReactNode;
  list: React.ReactNode;
  detail: React.ReactNode;
  listWidth?: number;
  minListWidth?: number;
  maxListWidth?: number;
  storageKey?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readStoredWidth(storageKey: string | undefined, fallback: number, min: number, max: number): number {
  if (!storageKey || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
  } catch {
    return fallback;
  }
}

export function SplitPane({
  toolbar,
  list,
  detail,
  listWidth = 420,
  minListWidth = 280,
  maxListWidth = 760,
  storageKey,
}: SplitPaneProps) {
  const [width, setWidth] = useState(() => readStoredWidth(storageKey, listWidth, minListWidth, maxListWidth));
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; startWidth: number } | null>(null);

  useEffect(() => {
    if (!storageKey || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, String(Math.round(width)));
    } catch {
      // Ignore storage quota / private-mode errors
    }
  }, [storageKey, width]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragStartRef.current = { x: e.clientX, startWidth: width };
    setIsDragging(true);

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!dragStartRef.current) return;
      const containerWidth = containerRef.current?.clientWidth ?? 0;
      const effectiveMax = containerWidth > 0
        ? Math.min(maxListWidth, Math.max(minListWidth, containerWidth - 280))
        : maxListWidth;
      const delta = moveEvent.clientX - dragStartRef.current.x;
      setWidth(clamp(dragStartRef.current.startWidth + delta, minListWidth, effectiveMax));
    };

    const onPointerUp = () => {
      dragStartRef.current = null;
      setIsDragging(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }, [width, minListWidth, maxListWidth]);

  const handleDoubleClick = useCallback(() => {
    setWidth(clamp(listWidth, minListWidth, maxListWidth));
  }, [listWidth, minListWidth, maxListWidth]);

  return (
    <div style={{ padding: 16, height: '100%' }}>
      <Card elevation={Elevation.ONE} style={{ padding: 0, background: T.surface, overflow: 'hidden', display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ padding: '6px 16px', borderBottom: `1px solid ${T.borderLight}`, display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {toolbar}
        </div>
        <div
          ref={containerRef}
          style={{
            display: 'flex',
            flex: 1,
            minHeight: 0,
            userSelect: isDragging ? 'none' : undefined,
            cursor: isDragging ? 'col-resize' : undefined,
          }}
        >
          <div style={{ width, flexShrink: 0, overflow: 'auto' }}>
            {list}
          </div>
          <div
            role="separator"
            aria-orientation="vertical"
            onPointerDown={handlePointerDown}
            onDoubleClick={handleDoubleClick}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            style={{
              width: 5,
              flexShrink: 0,
              cursor: 'col-resize',
              display: 'flex',
              justifyContent: 'center',
              background: isDragging ? `${T.accent}28` : isHovered ? `${T.accent}14` : 'transparent',
              transition: isDragging ? undefined : 'background 120ms ease',
            }}
          >
            <div
              style={{
                width: 1,
                height: '100%',
                background: isDragging || isHovered ? T.accent : T.borderLight,
              }}
            />
          </div>
          <div style={{ flex: 1, minWidth: 0, overflow: 'auto' }}>
            {detail}
          </div>
        </div>
      </Card>
    </div>
  );
}
