async function* events(body) {
  if (!body) {
    throw new Error('Provider returned no response stream.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  const extract = (frame) =>
    frame
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');

  for await (const chunk of body) {
    buffer = (buffer + decoder.decode(chunk, { stream: true })).replace(/\r\n/g, '\n');

    let index;

    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);

      if (frame.length > 1024 * 1024) {
        throw new Error('Provider stream frame is too large.');
      }

      const value = extract(frame);
      if (value) yield value;
    }

    if (buffer.length > 1024 * 1024) {
      throw new Error('Provider stream frame is too large.');
    }
  }

  buffer += decoder.decode();

  const value = extract(buffer);
  if (value) yield value;
}

async function streamReply({ provider, model, key, messages, signal, onDelta }, fetcher = fetch) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };

  let url;
  let body;

  if (provider === 'openai') {
    url = 'https://api.openai.com/v1/responses';
    headers.Authorization = `Bearer ${key}`;

    body = {
      model,
      input: messages,
      stream: true,
      store: false,
      max_output_tokens: 4096,
    };
  } else if (provider === 'xai') {
    url = 'https://api.x.ai/v1/chat/completions';
    headers.Authorization = `Bearer ${key}`;

    body = {
      model,
      messages,
      stream: true,
      max_tokens: 4096,
    };
  } else if (provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages';
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';

    body = {
      model,
      messages,
      stream: true,
      max_tokens: 4096,
    };
  } else if (provider === 'gemini') {
    const name = model.replace(/^models\//, '');

    url =
      'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(name) +
      ':streamGenerateContent?alt=sse';

    headers['x-goog-api-key'] = key;

    body = {
      contents: messages.map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      })),
      generationConfig: {
        maxOutputTokens: 4096,
      },
    };
  } else {
    throw new Error('Unsupported chat provider.');
  }

  let response;

  try {
    response = await fetcher(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
      redirect: 'error',
    });
  } catch {
    throw new Error('Could not reach the provider.');
  }

  if (!response.ok) {
    const reason = {
      400: 'Provider rejected this model or request.',
      401: 'API key was rejected.',
      403: 'API key lacks access to this model.',
      429: 'Provider rate limit or quota reached.',
    }[response.status];

    throw new Error(reason || `Provider returned HTTP ${response.status}.`);
  }

  let terminal = false;
  let status = 'completed';

  try {
    for await (const value of events(response.body)) {
      if (value === '[DONE]') {
        if (provider === 'xai') terminal = true;
        continue;
      }

      let event;

      try {
        event = JSON.parse(value);
      } catch {
        throw new Error('Provider sent an invalid stream event.');
      }

      if (event.error || event.type === 'error' || event.type === 'response.failed') {
        throw new Error('Provider reported a generation error.');
      }

      if (provider === 'openai') {
        if (
          ['response.output_text.delta', 'response.refusal.delta'].includes(event.type) &&
          typeof event.delta === 'string'
        ) {
          onDelta(event.delta);
        }

        if (event.type === 'response.completed') {
          terminal = true;
        }

        if (event.type === 'response.incomplete') {
          terminal = true;
          status = 'incomplete';
        }
      } else if (provider === 'xai') {
        const choice = event.choices?.[0];

        if (typeof choice?.delta?.content === 'string') {
          onDelta(choice.delta.content);
        }

        if (choice?.finish_reason) {
          terminal = true;

          if (choice.finish_reason !== 'stop') {
            status = 'incomplete';
          }
        }
      } else if (provider === 'anthropic') {
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
          onDelta(event.delta.text);
        }

        if (
          event.type === 'message_delta' &&
          event.delta?.stop_reason &&
          !['end_turn', 'stop_sequence'].includes(event.delta.stop_reason)
        ) {
          status = 'incomplete';
        }

        if (event.type === 'message_stop') {
          terminal = true;
        }
      } else {
        if (event.promptFeedback?.blockReason) {
          throw new Error('Provider blocked this prompt.');
        }

        const candidate = event.candidates?.[0];

        for (const part of candidate?.content?.parts || []) {
          if (!part.thought && typeof part.text === 'string') {
            onDelta(part.text);
          }
        }

        if (candidate?.finishReason) {
          terminal = true;

          if (candidate.finishReason !== 'STOP') {
            status = 'incomplete';
          }
        }
      }
    }
  } catch (error) {
    if (error.message?.startsWith('Provider ')) throw error;
    throw new Error('Provider stream was interrupted.');
  }

  if (!terminal) {
    throw new Error('Provider stream ended before completion.');
  }

  return status;
}

module.exports = { streamReply };
