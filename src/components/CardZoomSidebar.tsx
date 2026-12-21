import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  MessageSquare,
  ScrollText,
  Send,
  ZoomIn,
} from 'lucide-react';
import type { RoomChatMessage } from '../services/onlineSocket';
import { useGameStore } from '../store/useGameStore';
import type { Card } from '../types/card';
import type { RallyLogEntry } from '../types/game';

const EMPTY_LOGS: RallyLogEntry[] = [];
const EMPTY_CHAT: RoomChatMessage[] = [];
const QUICK_CHAT_PHRASES = ['Boa partida!', 'Boa jogada!', 'GG!'] as const;

function VolleyballEmblemSvg({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <circle cx="18" cy="18" r="16" fill="#f8fafc" stroke="#1e3a8a" strokeWidth="1.5" />
      <path d="M5 12.5A15.5 15.5 0 0 1 28.5 7.5C23 11 19 15 17 18c-4-1.5-8.5-3.2-12-5.5Z" fill="#2563eb" />
      <path d="M29.8 9.2A15.5 15.5 0 0 1 27 30.8c-2-5-4.5-9.5-9.5-12.5 3.6-3.8 7.6-6.8 12.3-9.1Z" fill="#facc15" />
      <path d="M4.2 14.5c4.5 2.4 9 4 13 5.2-1.8 4.4-2.5 9-1.8 13.8A15.5 15.5 0 0 1 4.2 14.5Z" fill="#facc15" />
      <circle cx="18" cy="18" r="15.5" fill="none" stroke="#0f172a" strokeWidth="1.6" />
      <path d="M4.6 13.4c5 2.6 9.5 4.2 13.4 5.2M18 18.6c-2.2 4.4-2.8 9.2-2.2 14.4M18 18.6c3.8-4 8-7.4 12.5-9.6" fill="none" stroke="#0f172a" strokeWidth="1.2" />
    </svg>
  );
}

function StatCell({
  label,
  value,
  accent,
}: {
  label: string;
  value: number | null;
  accent?: string;
}) {
  return (
    <div className="flex flex-col items-center rounded border border-white/[0.08] bg-[#0b0e14] py-1">
      <span className="font-display text-[10px] font-bold tracking-wider text-slate-400">
        {label}
      </span>
      <span
        className={`font-display text-base font-extrabold leading-tight ${value !== null ? (accent ?? 'text-orange-400') : 'text-slate-600'}`}
      >
        {value ?? '-'}
      </span>
    </div>
  );
}

function FormattedSkillText({ text }: { text: string }) {
  if (!text) {
    return (
      <span className="italic text-slate-500">Sem texto de habilidade.</span>
    );
  }
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('[') && part.endsWith(']')) {
          return (
            <span
              key={idx}
              className="mx-0.5 inline-block rounded bg-orange-500/20 px-1.5 py-0.5 text-[11px] font-bold text-orange-300 ring-1 ring-orange-500/40"
            >
              {part}
            </span>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}

function formatChatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function CardZoomSidebar({ showLog = false }: { showLog?: boolean }) {
  const hoveredCard = useGameStore((s) => s.hoveredCard);
  const pinnedCard = useGameStore((s) => s.pinnedCard);
  const zoomModalCard = useGameStore((s) => s.zoomModalCard);
  const setPinnedCard = useGameStore((s) => s.setPinnedCard);
  const openZoomModal = useGameStore((s) => s.openZoomModal);
  const gameMode = useGameStore((s) => s.game?.mode ?? null);
  const onlineSeat = useGameStore((s) => s.onlineSeat);
  const logs = useGameStore((s) => s.game?.logs ?? EMPTY_LOGS);
  const chatMessages = useGameStore((s) => s.onlineChatMessages ?? EMPTY_CHAT);
  const sendOnlineChatMessage = useGameStore((s) => s.sendOnlineChatMessage);

  const isOnlineMatch = gameMode === 'online';

  // Collapsed by default so the Card Inspector gets full height on 1280x720!
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeFooterTab, setActiveFooterTab] = useState<'LOG' | 'CHAT'>('LOG');
  const [lastSeenLogCount, setLastSeenLogCount] = useState(0);
  const [lastSeenChatCount, setLastSeenChatCount] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [showJpText, setShowJpText] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const activeCard: Card | null = hoveredCard ?? pinnedCard;

  useEffect(() => {
    setShowJpText(false);
  }, [activeCard?.id]);

  // If leaving Online mode, ensure footer tab resets to LOG
  useEffect(() => {
    if (!isOnlineMatch && activeFooterTab === 'CHAT') {
      setActiveFooterTab('LOG');
    }
  }, [isOnlineMatch, activeFooterTab]);

  useEffect(() => {
    if (drawerOpen && activeFooterTab === 'LOG') {
      setLastSeenLogCount(logs.length);
    }
  }, [drawerOpen, activeFooterTab, logs.length]);

  useEffect(() => {
    if (drawerOpen && activeFooterTab === 'CHAT') {
      setLastSeenChatCount(chatMessages.length);
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [drawerOpen, activeFooterTab, chatMessages.length]);

  const unreadLogs =
    drawerOpen && activeFooterTab === 'LOG'
      ? 0
      : Math.max(0, logs.length - lastSeenLogCount);

  const unreadChats =
    !isOnlineMatch || (drawerOpen && activeFooterTab === 'CHAT')
      ? 0
      : Math.max(0, chatMessages.length - lastSeenChatCount);

  // Keyboard shortcut: press "Z" to toggle enlarged Card Zoom Modal for inspected card
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (
        e.key.toLowerCase() === 'z' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        if (zoomModalCard) {
          openZoomModal(null);
        } else if (activeCard) {
          openZoomModal(activeCard);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCard, zoomModalCard, openZoomModal]);

  function handleSelectFooterTab(tab: 'LOG' | 'CHAT') {
    if (drawerOpen && activeFooterTab === tab) {
      setDrawerOpen(false);
    } else {
      setActiveFooterTab(tab);
      setDrawerOpen(true);
    }
  }

  function handleSendChat(e?: React.FormEvent) {
    e?.preventDefault();
    const cleaned = chatInput.trim();
    if (!cleaned) return;
    sendOnlineChatMessage(cleaned);
    setChatInput('');
  }

  return (
    <aside className="flex w-full shrink-0 flex-col border-t border-white/[0.08] bg-[#0d1017] lg:h-full lg:w-76 lg:border-l lg:border-t-0 xl:w-[320px]">
      {/* EXPANDED CARD INSPECTOR */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
        <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/[0.08] pb-2">
          <div className="flex items-center gap-2">
            <span className="h-3.5 w-1 rounded-full bg-orange-500" />
            <span className="font-display text-sm font-extrabold uppercase tracking-widest text-slate-200">
              Inspetor de Carta
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {activeCard && (
              <button
                type="button"
                data-testid="inspector-zoom-btn"
                onClick={() => openZoomModal(activeCard)}
                className="inline-flex items-center gap-1 rounded bg-orange-500/18 px-2 py-0.5 text-[10px] font-bold text-orange-300 ring-1 ring-orange-500/40 transition hover:bg-orange-500/30"
                title="Abrir carta ampliada no centro (atalho Z)"
              >
                <ZoomIn className="h-3 w-3" strokeWidth={1.75} />
                <span>Ampliar (Z)</span>
              </button>
            )}
            {pinnedCard && !hoveredCard && (
              <button
                type="button"
                onClick={() => setPinnedCard(null)}
                className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/10"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {activeCard ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            {/* Large, sharp official card artwork */}
            <button
              type="button"
              onClick={() => openZoomModal(activeCard)}
              title="Clique para ampliar no centro (ou pressione Z)"
              className="group relative mx-auto w-full max-w-[234px] shrink-0 overflow-hidden rounded-lg border border-white/15 bg-[#0a0d13] shadow-[0_12px_28px_rgba(0,0,0,0.65)] transition hover:border-orange-400"
            >
              <img
                src={activeCard.localImage}
                alt={activeCard.name}
                className="aspect-[63/88] w-full object-cover"
              />
            </button>

            {/* Identity & Metadata */}
            <div>
              <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-orange-300 ring-1 ring-orange-500/30">
                  {activeCard.id}
                </span>
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                  {activeCard.rarity}
                </span>
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                  {activeCard.cardType}
                </span>
                {activeCard.language === 'jp' && (
                  <span
                    data-testid="jp-translation-badge"
                    className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-fuchsia-300 ring-1 ring-fuchsia-500/40"
                    title="Carta do catálogo JP com tradução padronizada para inglês (não oficial)"
                  >
                    JP · Unofficial EN
                  </span>
                )}
              </div>
              <h3 className="font-display mt-1.5 text-xl font-extrabold leading-tight tracking-wide text-white">
                {showJpText && activeCard.nameJa
                  ? activeCard.nameJa
                  : activeCard.name}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {[
                  showJpText && activeCard.affiliationJa
                    ? activeCard.affiliationJa
                    : (activeCard.affiliation ?? activeCard.school),
                  activeCard.position,
                ]
                  .filter(Boolean)
                  .join(' • ') || activeCard.set}
              </p>
            </div>

            {/* 5 Condensed Stat Cells */}
            <div className="grid grid-cols-5 gap-1">
              <StatCell
                label="SRV"
                value={activeCard.stats.serve}
                accent="text-amber-400"
              />
              <StatCell
                label="RCV"
                value={activeCard.stats.receive}
                accent="text-emerald-400"
              />
              <StatCell
                label="SET"
                value={activeCard.stats.toss}
                accent="text-sky-400"
              />
              <StatCell
                label="ATK"
                value={activeCard.stats.attack}
                accent="text-rose-400"
              />
              <StatCell
                label="BLK"
                value={activeCard.stats.block}
                accent="text-violet-400"
              />
            </div>

            {/* Official/Unofficial English Skill Text with left orange accent bar */}
            <div
              data-testid="inspector-skill-box"
              className="min-h-[76px] flex-1 overflow-y-auto rounded-md border border-white/[0.08] border-l-2 border-l-orange-500 bg-[#0b0e14]/95 p-2.5 text-xs leading-relaxed text-slate-200"
            >
              {activeCard.language === 'jp' &&
                (activeCard.skillJa || activeCard.noteJa) && (
                  <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-white/[0.07] pb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {showJpText ? 'Texto Original (JP)' : 'Tradução EN'}
                    </span>
                    <button
                      type="button"
                      data-testid="toggle-jp-text-btn"
                      onClick={() => setShowJpText((v) => !v)}
                      className="rounded bg-white/[0.07] px-2 py-0.5 text-[10px] font-bold text-orange-300 transition hover:bg-white/12"
                    >
                      {showJpText ? 'Ver tradução EN' : 'Ver texto JP'}
                    </button>
                  </div>
                )}
              <div className="whitespace-pre-line">
                <FormattedSkillText
                  text={
                    showJpText && activeCard.skillJa
                      ? activeCard.skillJa
                      : activeCard.skillText
                  }
                />
              </div>
              {(showJpText ? activeCard.noteJa : activeCard.annotation) && (
                <div className="mt-2 whitespace-pre-line border-t border-white/[0.07] pt-1.5 text-[11px] text-slate-400">
                  {showJpText ? activeCard.noteJa : activeCard.annotation}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-halftone-matte flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.1] bg-[#0a0d13]/60 px-5 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-orange-500/30 bg-orange-500/10 shadow-inner">
              <VolleyballEmblemSvg className="h-7 w-7" />
            </div>
            <p className="font-display mt-3 text-base font-bold uppercase tracking-wider text-slate-300">
              Passe o mouse sobre uma carta
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              A arte em alta resolução e os atributos aparecem aqui. Clique com o
              botão direito ou pressione{' '}
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-bold text-slate-200">
                Z
              </kbd>{' '}
              para ampliar no centro.
            </p>
          </div>
        )}
      </div>

      {/* COLLAPSIBLE LOG / CHAT TABBED FOOTER (collapsed by default!) */}
      {showLog && (
        <div
          data-testid="sidebar-footer-panel"
          className="shrink-0 border-t border-white/[0.08] bg-[#0a0d13]"
        >
          {/* Tab Header Strip */}
          <div className="flex items-stretch justify-between">
            <div className="flex flex-1 items-stretch">
              <button
                type="button"
                data-testid="battle-log-toggle"
                aria-expanded={drawerOpen && activeFooterTab === 'LOG'}
                onClick={() => handleSelectFooterTab('LOG')}
                className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2.5 py-2 text-left transition ${
                  drawerOpen && activeFooterTab === 'LOG'
                    ? 'border-orange-500 bg-white/[0.04] text-white'
                    : 'border-transparent text-slate-300 hover:bg-white/[0.03]'
                }`}
              >
                <ScrollText className="h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={1.75} />
                <span className="font-display text-xs font-extrabold uppercase tracking-widest">
                  Log
                </span>
                <span
                  data-testid="battle-log-badge"
                  className={`font-display rounded px-1.5 py-0.5 text-[11px] font-extrabold leading-none ${
                    unreadLogs > 0
                      ? 'bg-orange-500/25 text-orange-300 ring-1 ring-orange-500/50'
                      : 'bg-white/[0.07] text-slate-300'
                  }`}
                >
                  {logs.length}
                </span>
                {unreadLogs > 0 && !(drawerOpen && activeFooterTab === 'LOG') && (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-400" />
                )}
              </button>

              {isOnlineMatch && (
                <button
                  type="button"
                  data-testid="chat-tab-btn"
                  aria-expanded={drawerOpen && activeFooterTab === 'CHAT'}
                  onClick={() => handleSelectFooterTab('CHAT')}
                  className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 border-l border-l-white/[0.06] px-2.5 py-2 text-left transition ${
                    drawerOpen && activeFooterTab === 'CHAT'
                      ? 'border-b-cyan-400 bg-white/[0.04] text-white'
                      : 'border-b-transparent text-slate-300 hover:bg-white/[0.03]'
                  }`}
                >
                  <MessageSquare
                    className="h-3.5 w-3.5 shrink-0 text-cyan-400"
                    strokeWidth={1.75}
                  />
                  <span className="font-display text-xs font-extrabold uppercase tracking-widest">
                    Chat
                  </span>
                  {unreadChats > 0 && (
                    <span
                      data-testid="chat-unread-badge"
                      className="font-display rounded bg-cyan-500/25 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-cyan-200 ring-1 ring-cyan-400/50"
                    >
                      +{unreadChats}
                    </span>
                  )}
                </button>
              )}
            </div>

            <button
              type="button"
              aria-label={drawerOpen ? 'Recolher painel' : 'Expandir painel'}
              onClick={() => setDrawerOpen((v) => !v)}
              className="flex items-center justify-center border-l border-white/[0.06] px-2.5 text-slate-400 transition hover:bg-white/[0.04] hover:text-white"
            >
              <ChevronDown
                strokeWidth={1.75}
                className={`h-4 w-4 transition-transform duration-150 ${
                  drawerOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          {/* LOG DRAWER */}
          {drawerOpen && activeFooterTab === 'LOG' && (
            <div
              data-testid="battle-log-drawer"
              className="max-h-56 space-y-1.5 overflow-y-auto border-t border-white/[0.07] px-3 py-2"
            >
              {logs.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-slate-500">
                  Nenhum registro ainda.
                </p>
              ) : (
                logs.map((entry) => {
                  const isEffect =
                    entry.message.startsWith('[Efeito]') ||
                    entry.message.startsWith('[Busca]') ||
                    entry.message.startsWith('[Escolha]') ||
                    entry.message.startsWith('[Custo]') ||
                    entry.message.startsWith('[Mão]') ||
                    entry.message.startsWith('[Descarte]') ||
                    entry.message.startsWith('[Eventos]');
                  const isManual =
                    entry.message.startsWith('[Ajuste Manual]') ||
                    entry.message.startsWith('[Fallback Manual]');

                  return (
                    <div
                      key={entry.id}
                      className={`rounded border px-2.5 py-1.5 text-[11px] leading-snug ${
                        isManual
                          ? 'border-amber-500/40 bg-amber-950/30 text-amber-100'
                          : isEffect
                            ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
                            : entry.actor === 'system'
                              ? 'border-white/[0.08] bg-[#0e121a] text-slate-300'
                              : entry.actor === 'p1'
                                ? 'border-orange-500/25 bg-orange-950/20 text-orange-100'
                                : 'border-rose-500/25 bg-rose-950/20 text-rose-100'
                      }`}
                    >
                      <div className="mb-0.5 flex items-center justify-between text-[10px] opacity-70">
                        <span className="font-bold">
                          Set {entry.setNumber} · {entry.phase}
                        </span>
                        <span>{entry.timestamp}</span>
                      </div>
                      <p>{entry.message}</p>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ONLINE CHAT DRAWER (pure text, room-scoped only) */}
          {drawerOpen && isOnlineMatch && activeFooterTab === 'CHAT' && (
            <div
              data-testid="online-chat-drawer"
              className="flex h-60 flex-col border-t border-white/[0.07]"
            >
              {/* Message list */}
              <div className="flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2">
                {chatMessages.length === 0 ? (
                  <p className="py-5 text-center text-[11px] text-slate-500">
                    Chat privado desta sala. Mande um cumprimento!
                  </p>
                ) : (
                  chatMessages.map((msg) => {
                    const isSelf = msg.seat === onlineSeat;
                    return (
                      <div
                        key={msg.id}
                        data-testid="chat-message-item"
                        className={`rounded border px-2 py-1.5 text-[11px] leading-snug ${
                          isSelf
                            ? 'ml-4 border-orange-500/30 bg-orange-500/12 text-orange-50'
                            : 'mr-4 border-cyan-500/25 bg-cyan-950/30 text-slate-100'
                        }`}
                      >
                        <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px]">
                          <span
                            className={`truncate font-bold ${
                              isSelf ? 'text-orange-300' : 'text-cyan-300'
                            }`}
                          >
                            {msg.senderName}
                          </span>
                          <span className="shrink-0 text-slate-500">
                            {formatChatTime(msg.createdAt)}
                          </span>
                        </div>
                        <p className="break-words text-slate-200">{msg.text}</p>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Compact 1-click quick phrases */}
              <div className="flex flex-wrap gap-1 border-t border-white/[0.06] bg-[#0c1018] px-2 py-1.5">
                {QUICK_CHAT_PHRASES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    data-testid={`chat-quick-${phrase}`}
                    onClick={() => sendOnlineChatMessage(phrase)}
                    className="rounded border border-white/10 bg-[#14171f] px-2 py-0.5 text-[10px] font-semibold text-slate-300 transition hover:border-orange-500/50 hover:text-orange-200"
                  >
                    {phrase}
                  </button>
                ))}
              </div>

              {/* Input + Send icon */}
              <form
                onSubmit={handleSendChat}
                className="flex items-center gap-1.5 border-t border-white/[0.07] bg-[#0b0e14] p-2"
              >
                <input
                  type="text"
                  data-testid="chat-input"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={160}
                  placeholder="Mensagem..."
                  className="min-w-0 flex-1 rounded border border-white/12 bg-[#14171f] px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="chat-send-btn"
                  disabled={!chatInput.trim()}
                  aria-label="Enviar mensagem"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-orange-500 text-slate-950 transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
