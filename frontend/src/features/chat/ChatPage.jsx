import React, { useEffect, useRef, useState } from 'react';
import '../../styles/chat.css';

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function ChatPage({ user }) {
  const [threads, setThreads] = useState([]);
  const [providers, setProviders] = useState([]);
  const [provider, setProvider] = useState('');
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const selected = useRef('');
  const loadVersion = useRef(0);
  const mounted = useRef(false);
  const bottom = useRef(null);

  const running =
    threads.some((value) => value.running) ||
    messages.some((value) => value.status === 'streaming');

  async function refresh() {
    const rows = await request(window.orbit.chat.list());
    if (mounted.current) setThreads(rows);
  }

  async function open(id) {
    const version = ++loadVersion.current;
    selected.current = id;

    setThread(null);
    setMessages([]);
    setError('');
    setText('');
    setLoading(true);

    try {
      const value = await request(window.orbit.chat.get(id));

      if (mounted.current && version === loadVersion.current) {
        setThread(value.thread);

        setMessages((current) =>
          value.messages.map((message) => {
            const newer = current.find((item) => item.id === message.id);

            if (
              newer &&
              ((newer.status !== 'streaming' && message.status === 'streaming') ||
                newer.content.length > message.content.length)
            ) {
              return newer;
            }

            return message;
          }),
        );
      }
    } catch (err) {
      if (mounted.current && version === loadVersion.current) {
        setError(err.message);
      }
    } finally {
      if (mounted.current && version === loadVersion.current) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    mounted.current = true;

    if (!user) {
      return () => {
        mounted.current = false;
      };
    }

    Promise.all([request(window.orbit.chat.list()), request(window.orbit.ai.list())])
      .then(([history, connections]) => {
        if (!mounted.current) return;

        const available = connections.filter((value) => value.configured && value.selectedModel);

        setThreads(history);
        setProviders(available);
        setProvider(available[0]?.id || '');
      })
      .catch((err) => {
        if (mounted.current) setError(err.message);
      });

    const unsubscribe = window.orbit.chat.onUpdate((value) => {
      if (value.threadId === selected.current) {
        setMessages((current) => {
          const exists = current.some((message) => message.id === value.message.id);

          return exists
            ? current.map((message) => (message.id === value.message.id ? value.message : message))
            : [...current, value.message];
        });
      }

      if (value.message.status !== 'streaming') {
        void refresh().catch(() => {});
      }
    });

    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [user?.id]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [messages]);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setError('');

    try {
      const value = await request(
        window.orbit.chat.send({
          id: thread?.id,
          provider,
          text,
        }),
      );

      if (!mounted.current) return;

      setText('');
      await open(value.id);
      await refresh();
    } catch (err) {
      if (mounted.current) setError(err.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);

    try {
      await request(window.orbit.chat.stop(thread.id));
      await refresh();
    } catch (err) {
      if (mounted.current) setError(err.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (!user) {
    return (
      <section>
        <h2>Chat</h2>
        <p>Sign in to use Chat.</p>
      </section>
    );
  }

  return (
    <section className="orbit-chat">
      <aside className="chat-history">
        <button
          disabled={busy || loading}
          onClick={() => {
            ++loadVersion.current;
            selected.current = '';
            setThread(null);
            setMessages([]);
            setText('');
            setError('');
          }}
        >
          New chat
        </button>

        <h3>Recent conversations</h3>

        {threads.map((value) => (
          <button
            key={value.id}
            disabled={busy || loading}
            className={thread?.id === value.id ? 'selected' : ''}
            onClick={() => open(value.id)}
          >
            {value.title}
            {value.running ? ' · generating' : ''}
          </button>
        ))}

        {!threads.length && <p>No conversations yet.</p>}
      </aside>

      <div className="chat-conversation">
        <h2>{thread?.title || 'New chat'}</h2>

        {thread ? (
          <p>
            {thread.provider} · {thread.model}
          </p>
        ) : (
          <>
            <label htmlFor="chat-provider">Provider and saved model</label>

            <select
              id="chat-provider"
              value={provider}
              disabled={busy || loading}
              onChange={(event) => {
                setProvider(event.target.value);
              }}
            >
              <option value="">Configure a provider in Profile settings</option>

              {providers.map((value) => (
                <option key={value.id} value={value.id}>
                  {value.name} · {value.selectedModel}
                </option>
              ))}
            </select>
          </>
        )}

        {error && (
          <p role="alert" className="chat-error">
            {error}
          </p>
        )}

        <div className="chat-messages" aria-live="polite">
          {loading && <p>Loading conversation…</p>}

          {messages.map((message) => (
            <article key={message.id} className={'chat-message ' + message.role}>
              <strong>{message.role === 'user' ? 'You' : 'Assistant'}</strong>

              <div>
                {message.content ||
                  (message.status === 'streaming' ? 'Waiting for response…' : 'No text returned.')}
              </div>

              {message.status !== 'completed' && (
                <small>
                  {message.status}
                  {message.error ? ' · ' + message.error : ''}
                </small>
              )}
            </article>
          ))}

          <div ref={bottom} />
        </div>

        <form onSubmit={send}>
          <label htmlFor="chat-text">Message</label>

          <textarea
            id="chat-text"
            value={text}
            maxLength={16000}
            rows={4}
            disabled={busy || loading}
            onChange={(event) => setText(event.target.value)}
          />

          <div className="chat-actions">
            <button
              type="submit"
              disabled={busy || loading || running || !text.trim() || (!thread && !provider)}
            >
              Send
            </button>

            {thread && messages.some((value) => value.status === 'streaming') && (
              <button type="button" disabled={busy} onClick={stop}>
                Stop generating
              </button>
            )}
          </div>
        </form>

        <p className="chat-note">
          Messages are sent to the selected provider and may incur API charges. Conversation history
          is saved on this device. Saved partial replies are included when you continue a
          conversation.
        </p>
      </div>
    </section>
  );
}
