import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { set, toast, useStore } from '../lib/store';
import { loadChat, markChatRead, navigate, savePrefs, sendChat, sendTyping } from '../lib/net';
import { clockTime, dayLabel, timeAgo } from '../lib/format';
import { useNow } from './Shell';
import type { ChatMessage } from '../../shared/types';

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return reject(new Error('Please share a PNG, JPG, WEBP or GIF image'));
    const r = new FileReader();
    r.onload = () => {
      const url = r.result as string;
      if (url.length <= 1_900_000 || file.type === 'image/gif') {
        if (url.length > 1_990_000) return reject(new Error('Image is too large (max 1.5 MB)'));
        return resolve(url);
      }
      // Downscale large screenshots so they fit.
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('Could not read that image'));
      img.src = url;
    };
    r.onerror = () => reject(new Error('Could not read that image'));
    r.readAsDataURL(file);
  });
}

function SystemCardView({ m }: { m: ChatMessage }) {
  const card = m.card;
  if (!card) return null;
  if (card.type === 'changelog') {
    return (
      <button className="sys-card" onClick={() => set({ modal: { type: 'whatsnew' } })}>
        <span className="sys-ico">✨</span>
        <span><b>Update shipped · v{card.version}</b>{card.title}{m.body && <small>{m.body}</small>}</span>
      </button>
    );
  }
  if (card.type === 'gift') {
    return (
      <div className="sys-card">
        <span className="sys-ico">🎁</span>
        <span><b>Gift box opened</b>{card.title}</span>
      </div>
    );
  }
  if (card.type === 'notice') {
    return <div className="sys-card"><span className="sys-ico">📣</span><span>{card.text}</span></div>;
  }
  return null;
}

export function Chat({ onClose }: { onClose?: () => void }) {
  const me = useStore((s) => s.user);
  const other = useStore((s) => s.other);
  const chat = useStore((s) => s.chat);
  const listRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stick = useRef(true);
  const now = useNow(15000);

  useEffect(() => {
    if (!chat.loaded) void loadChat();
  }, [chat.loaded]);

  useEffect(() => {
    const onFocus = () => markChatRead();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    if (document.hasFocus()) markChatRead();
  }, [chat.messages.length]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages.length, chat.loaded]);

  const onScroll = async () => {
    const el = listRef.current!;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 40 && chat.hasMore && chat.messages.length) {
      const h = el.scrollHeight;
      await loadChat(chat.messages[0].id);
      requestAnimationFrame(() => (el.scrollTop = el.scrollHeight - h));
    }
  };

  const submit = async () => {
    const body = text.trim();
    if ((!body && !preview) || sending) return;
    setSending(true);
    try {
      await sendChat(body, preview ?? undefined);
      setText('');
      setPreview(null);
      stick.current = true;
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    } finally {
      setSending(false);
    }
  };

  const attach = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPreview(await readImage(file));
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    }
  };

  const typing = chat.otherTypingUntil > Date.now();
  const lastMine = [...chat.messages].reverse().find((m) => m.senderId === me?.id && m.kind === 'text');
  let lastDay = '';

  return (
    <div className="chat" data-feedback-id="chat">
      <div className="chat-head">
        <div className={`avatar ${other?.role}`}>{other?.name?.[0] ?? '?'}<i className={other?.online ? 'online' : ''} /></div>
        <div className="chat-who">
          <b>{other?.name}</b>
          <span>
            {typing ? 'typing…' : other?.online ? (other.role === 'developer' ? 'Developer · online now' : `Online${other.screen ? ` · on ${other.screen}` : ''}`) : other?.lastSeenAt ? `Last seen ${timeAgo(other.lastSeenAt, now)}` : 'Offline · messages wait for them'}
          </span>
        </div>
        {onClose && <button className="icon-btn" onClick={onClose} aria-label="Close chat">×</button>}
      </div>
      <div className="chat-list" ref={listRef} onScroll={onScroll}>
        {chat.hasMore && <div className="chat-more">Scroll up for earlier messages</div>}
        {chat.loaded && chat.messages.length === 0 && (
          <div className="chat-empty">
            <b>This is your private line to {other?.name}.</b>
            <span>Only the two of you can see these messages. {me?.role === 'client' ? 'Ask for a change, report a bug, or just say hi — updates appear in the game.' : 'Say hi!'}</span>
          </div>
        )}
        {chat.messages.map((m) => {
          const day = dayLabel(m.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          const mine = m.senderId === me?.id;
          return (
            <Fragment key={m.id}>
              {showDay && <div className="chat-day">{day}</div>}
              {m.kind === 'system' ? (
                <div className="chat-sys"><SystemCardView m={m} /></div>
              ) : (
                <div className={`msg ${mine ? 'mine' : 'theirs'}`}>
                  <div className="bubble">
                    {m.imageUrl && (
                      <a href={m.imageUrl} target="_blank" rel="noreferrer"><img src={m.imageUrl} alt="Shared image" loading="lazy" onLoad={() => stick.current && listRef.current && (listRef.current.scrollTop = listRef.current.scrollHeight)} /></a>
                    )}
                    {m.body && <p>{m.body}</p>}
                    <span className="meta">
                      {clockTime(m.createdAt)}
                      {mine && <i className={m.readAt ? 'read' : ''}>{m.readAt ? '✓✓' : '✓'}</i>}
                    </span>
                  </div>
                  {mine && m.id === lastMine?.id && m.readAt && <small className="seen">Seen {timeAgo(m.readAt, now)}</small>}
                </div>
              )}
            </Fragment>
          );
        })}
        {typing && <div className="msg theirs"><div className="bubble typing"><i /><i /><i /></div></div>}
      </div>
      {preview && (
        <div className="chat-preview">
          <img src={preview} alt="Attachment preview" />
          <button onClick={() => setPreview(null)} aria-label="Remove image">×</button>
        </div>
      )}
      <div className="chat-compose">
        <button className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="Attach image">📎</button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ''; }} />
        <textarea
          rows={1}
          value={text}
          placeholder={`Message ${other?.name ?? ''}…`}
          onChange={(e) => { setText(e.target.value); sendTyping(); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          onPaste={(e) => {
            const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
            if (file) {
              e.preventDefault();
              void attach(file);
            }
          }}
        />
        <button className="send" onClick={submit} disabled={sending || (!text.trim() && !preview)} aria-label="Send">➤</button>
      </div>
    </div>
  );
}

export function ChatDrawer() {
  const open = useStore((s) => s.chatOpen);
  if (!open) return null;
  return (
    <aside className="chat-drawer">
      <Chat onClose={() => { set({ chatOpen: false }); savePrefs({ chatOpen: false }); }} />
    </aside>
  );
}

export function ChatScreen() {
  return (
    <div className="page chat-page">
      <Chat onClose={() => navigate('play')} />
    </div>
  );
}
