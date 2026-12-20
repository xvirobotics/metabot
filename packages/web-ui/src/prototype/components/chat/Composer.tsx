import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Mic, Paperclip, Send, Square } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useRealData } from '@/data/real-data';
import { api } from '../../../lib/api';
import { useIsMobile } from '@/hooks/use-mobile';
import { Avatar, useToast } from '@/components/shared';

/**
 * Composer — 输入区（sticky bottom 玻璃拟态）
 * 多行输入（Enter 发送 / Shift+Enter 换行）、@ 触发 Agent 路由补全 Popover、
 * 语音输入双档：SpeechRecognition 优先，不支持时录音并提交真实 bridge STT。
 */

interface MentionTarget {
  id: string;
  kind: 'agent' | 'user';
}

interface Props {
  disabled?: boolean;
  onSend: (text: string) => void;
}

type RecState = { active: boolean; seconds: number; mode: 'native' | 'bridge' | null };

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function fmtSec(s: number): string {
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export default function Composer({ disabled, onSend }: Props) {
  const { agents: registeredAgents, documents } = useRealData();
  const toast = useToast();
  const isMobile = useIsMobile();
  const [value, setValue] = useState('');
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [rec, setRec] = useState<RecState>({ active: false, seconds: 0, mode: null });
  const taRef = useRef<HTMLTextAreaElement>(null);
  const recogRef = useRef<RecognitionLike | null>(null);
  const bridgeTimerRef = useRef(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const tickRef = useRef(0);

  // 候选：Agent 优先
  const candidates = useMemo<MentionTarget[]>(() => {
    const agents = registeredAgents.map((a) => ({ id: a.name, kind: 'agent' as const }));
    const users = [...new Set(documents.map((doc) => doc.author).filter((id) => id.includes('@')))]
      .map((id) => ({ id, kind: 'user' as const }));
    return [...agents, ...users];
  }, [documents, registeredAgents]);

  const filtered = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return candidates.filter((c) => c.id.toLowerCase().includes(q)).slice(0, 6);
  }, [mention, candidates]);

  // 录音秒表
  useEffect(() => {
    if (!rec.active) return;
    tickRef.current = window.setInterval(() => setRec((r) => ({ ...r, seconds: r.seconds + 1 })), 1000);
    return () => window.clearInterval(tickRef.current);
  }, [rec.active]);

  // 卸载时清理语音资源
  useEffect(
    () => () => {
      recogRef.current?.stop();
      mediaRecorderRef.current?.stop();
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      window.clearInterval(bridgeTimerRef.current);
      window.clearInterval(tickRef.current);
    },
    [],
  );

  const autoResize = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
  }, []);

  const detectMention = useCallback((text: string, caret: number) => {
    const before = text.slice(0, caret);
    const m = /(?:^|\s)@([\w-]*)$/.exec(before);
    if (m) {
      setMention({ start: caret - m[1].length - 1, query: m[1] });
      setMentionIdx(0);
    } else {
      setMention(null);
    }
  }, []);

  const insertMention = useCallback(
    (target: MentionTarget) => {
      if (!mention) return;
      const next = `${value.slice(0, mention.start)}@${target.id} ${value.slice(taRef.current?.selectionStart ?? value.length)}`;
      setValue(next);
      setMention(null);
      requestAnimationFrame(() => {
        taRef.current?.focus();
        autoResize();
      });
    },
    [mention, value, autoResize],
  );

  const send = useCallback(() => {
    const text = value.trim();
    if (!text) return;
    onSend(text);
    setValue('');
    setMention(null);
    requestAnimationFrame(autoResize);
  }, [value, onSend, autoResize]);

  const stopRecording = useCallback(() => {
    recogRef.current?.stop();
    recogRef.current = null;
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    window.clearInterval(bridgeTimerRef.current);
    setRec({ active: false, seconds: 0, mode: null });
  }, []);

  const startRecording = useCallback(async () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => RecognitionLike;
      webkitSpeechRecognition?: new () => RecognitionLike;
    };
    const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (SR) {
      try {
        const r = new SR();
        r.lang = 'zh-CN';
        r.continuous = true;
        r.interimResults = true;
        r.onresult = (e) => {
          let final = '';
          for (let i = 0; i < e.results.length; i++) {
            const res = e.results[i];
            if (res.isFinal) final += res[0].transcript;
          }
          if (final) setValue((v) => (v ? `${v}${final}` : final));
        };
        r.onend = () => setRec((s) => (s.active ? { active: false, seconds: 0, mode: null } : s));
        r.start();
        recogRef.current = r;
        setRec({ active: true, seconds: 0, mode: 'native' });
        toast('语音输入中 · SpeechRecognition');
        return;
      } catch {
        /* 落入 bridge 回退 */
      }
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      mediaChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) mediaChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(mediaChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setRec({ active: false, seconds: 0, mode: null });
        void api
          .transcribeChatVoice(blob)
          .then((result) => {
            if (!result.success) throw new Error(result.error || 'transcription_failed');
            setValue((current) => (current ? `${current}${result.transcript}` : result.transcript));
            toast('bridge STT 转写完成');
          })
          .catch(() => toast('bridge STT 转写失败，请重试'));
      };
      recorder.start();
      setRec({ active: true, seconds: 0, mode: 'bridge' });
      toast('语音输入中 · bridge STT');
    } catch {
      toast('无法访问麦克风，请检查浏览器权限');
    }
  }, [toast]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && filtered.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIdx((i) => (i + 1) % filtered.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIdx((i) => (i - 1 + filtered.length) % filtered.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(filtered[mentionIdx]);
        return;
      }
      if (e.key === 'Escape') {
        setMention(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div
      className="glass relative shrink-0 border-x-0 border-b-0 p-4"
      style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
    >
      {/* @ 补全 Popover */}
      <AnimatePresence>
        {mention && filtered.length > 0 && (
          <motion.div
            initial={{ scale: 0.97, opacity: 0, y: 4 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.97, opacity: 0, y: 4 }}
            transition={{ duration: 0.15 }}
            className="glass absolute bottom-full left-4 z-30 mb-2 w-64 overflow-hidden rounded-lg p-1 shadow-modal"
          >
            <div className="hud-label px-2 py-1.5">// ROUTE TO AGENT</div>
            {filtered.map((c, i) => (
              <button
                key={`${c.kind}-${c.id}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMention(c);
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors',
                  i === mentionIdx ? 'bg-accent-soft' : 'hover:bg-[var(--bg-3)]',
                )}
              >
                <Avatar id={c.id} type={c.kind} size={20} />
                <span className={cn('font-mono text-[12px]', c.kind === 'agent' ? 'text-violet' : 'text-2')}>
                  @{c.id}
                </span>
                <span className="ml-auto font-mono text-[11px] uppercase text-3">{c.kind}</span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className={cn(
          'rounded-xl border bg-[var(--bg-2)] transition-shadow duration-200',
          'border-[var(--border-subtle)] focus-within:border-accent/50 focus-within:shadow-glow',
        )}
      >
        <textarea
          ref={taRef}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            setValue(e.target.value);
            detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
            autoResize();
          }}
          onKeyDown={onKeyDown}
          placeholder={isMobile ? '发消息…' : '发消息… @ 提及 Agent 路由消息'}
          className="w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-[14px] leading-relaxed text-1 outline-none placeholder:text-3"
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <button
            onClick={() => toast('当前服务端尚未开放附件上传接口')}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-3 transition-colors hover:bg-[var(--bg-3)] hover:text-1 sm:h-8 sm:w-8"
            title="附件"
            aria-label="附件"
          >
            <Paperclip size={15} />
          </button>
          <button
            onClick={() => (rec.active ? stopRecording() : void startRecording())}
            className={cn(
              'relative flex h-10 items-center gap-1.5 rounded-lg px-2 transition-colors sm:h-8',
              rec.active ? 'text-danger' : 'text-3 hover:bg-[var(--bg-3)] hover:text-1',
            )}
            title="语音输入"
            aria-label="语音输入"
          >
            {rec.active && (
              <span
                className="absolute inset-0 rounded-lg border border-danger/50"
                style={{ animation: 'pulse-ring 1.6s ease-out infinite' }}
              />
            )}
            {rec.active ? <Square size={13} /> : <Mic size={15} />}
            {rec.active && (
              <span className="mono text-[11px]">
                {fmtSec(rec.seconds)}
                {rec.mode === 'bridge' && <span className="ml-1 text-[11px] text-3">BRIDGE</span>}
              </span>
            )}
            {!rec.active && <span className="hidden text-[12px] sm:inline">语音输入</span>}
          </button>
          <span className="ml-auto hidden pb-0.5 pr-1 font-mono text-[11px] text-3 md:block">
            ↵ 发送 · ⇧↵ 换行
          </span>
          <button
            onClick={send}
            disabled={!value.trim()}
            className="flex h-10 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-medium text-[var(--bg-0)] transition-opacity hover:opacity-90 disabled:opacity-50 sm:h-8"
            aria-label="发送"
          >
            <Send size={13} /> 发送
          </button>
        </div>
      </div>
    </div>
  );
}
