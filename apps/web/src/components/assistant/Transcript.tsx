import { getProject, getSkill, type ToolCall } from '@portfolio/shared';
import { ArrowUpRight, Check } from 'lucide-react';
import * as m from 'motion/react-m';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import Markdown from 'react-markdown';
import { useRoute } from '../../hooks/useLocale';
import { send, setSpeech } from '../../services/conversation';
import { useAssistant, type Message, type MessageAction } from '../../stores/assistant';
import { describeTool, executeTool, externalTarget } from '../../tools/execute';

/** Model output is untrusted: no links, images or HTML ever reach the page. */
const ALLOWED = ['p', 'strong', 'em', 'ul', 'ol', 'li', 'code', 'br'];

function useToolLabel() {
  const { t } = useTranslation();
  const { locale } = useRoute();
  return (call: ToolCall): string => {
    const label = describeTool(call);
    switch (label.key) {
      case 'opened':
        return t('tool.opened', { name: t(`nav.${label.section}`) });
      case 'project':
        return t('tool.opened', { name: getProject(label.project)?.title[locale] ?? '' });
      case 'filtered':
      case 'evidence': {
        const name = label.skill
          ? getSkill(label.skill)?.name[locale]
          : t(`category.${label.category as 'automation'}`);
        return t(`tool.${label.key}`, { name });
      }
      default:
        return t(`tool.${label.key}`);
    }
  };
}

/** On small screens the conversation covers the fields, so it closes and the first one gets the focus. */
function openFields(call: ToolCall) {
  const field = () => document.getElementById('contact-name');
  useAssistant.setState({ sheetOpen: false });
  if (!field()) executeTool(call);
  setTimeout(() => {
    field()?.focus({ preventScroll: true });
    field()?.scrollIntoView({ block: 'center' });
  }, 100);
}

function Action({ action }: { action: MessageAction }) {
  const { t } = useTranslation();
  const label = useToolLabel();
  const { call, status } = action;
  const speechOn = useAssistant((s) => s.speechOn);
  const writing = useAssistant((s) => !!s.contact);
  const canMessage = useAssistant((s) => s.canMessage);
  if (status === 'failed') return <li className="text-warn">{t('tool.failed')}</li>;
  if (status === 'pending') {
    if (call.tool === 'enableVoice') {
      return (
        <li>
          <button
            type="button"
            disabled={speechOn}
            className="link min-h-8 text-ink disabled:text-mute"
            onClick={() => setSpeech(true)}
          >
            {label(call)}
          </button>
        </li>
      );
    }
    if (call.tool === 'sendMessage') {
      return (
        <li>
          <button
            type="button"
            disabled={writing}
            className="link min-h-8 text-ink disabled:text-mute"
            onClick={() => void send(t('suggest.message'))}
          >
            {label(call)}
          </button>
        </li>
      );
    }
    const target = externalTarget(call);
    if (!target) return null;
    return (
      <li>
        <a
          href={target}
          className="link inline-flex min-h-8 items-center gap-1 text-ink"
          {...(call.tool === 'downloadResume'
            ? { download: true }
            : { target: '_blank', rel: 'noopener noreferrer' })}
        >
          {label(call)}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </li>
    );
  }
  if (call.tool === 'showContact' && canMessage) {
    return (
      <li>
        <button type="button" className="link min-h-8 text-ink" onClick={() => openFields(call)}>
          {t('tool.fields')}
        </button>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-1.5 text-soft">
      <Check size={13} className="text-cyan" aria-hidden="true" />
      {label(call)}
    </li>
  );
}

/** The message exactly as it will be sent. The buttons only exist while it waits for an answer. */
function Review({ message }: { message: Message }) {
  const { t } = useTranslation();
  const open = useAssistant((s) => s.contact?.step === 'confirm' && s.messages.at(-1) === message);
  const { review } = message;
  if (!review) return null;
  return (
    <div className="mt-3 border-l border-line pl-4 text-[14px]">
      <dl>
        {(['name', 'email', 'message'] as const).map((field) => (
          <div key={field} className="mb-2">
            <dt className="text-[12px] text-mute">{t(`review.${field}`)}</dt>
            <dd className="[overflow-wrap:anywhere] whitespace-pre-wrap text-ink">
              {review[field]}
            </dd>
          </div>
        ))}
      </dl>
      {open && (
        <div className="flex flex-wrap gap-x-5">
          {(['send', 'redo', 'cancel'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              className={
                choice === 'send' ? 'link min-h-9 text-ink' : 'min-h-9 text-soft hover:text-ink'
              }
              onClick={() => void send(t(`review.${choice}`))}
            >
              {t(`review.${choice}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Entry({ message }: { message: Message }) {
  const { t } = useTranslation();
  if (message.role === 'user') {
    return (
      <li className="text-[14px] text-mute">
        <span className="sr-only">{t('assistant.you')}: </span>
        <span className="[overflow-wrap:anywhere] whitespace-pre-wrap">{message.text}</span>
      </li>
    );
  }
  const waiting = message.status === 'streaming' && !message.text;
  return (
    <m.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="pb-3 text-[15px] leading-[1.65] text-soft"
    >
      <div
        className={`answer [overflow-wrap:anywhere] text-ink/90 ${message.status === 'streaming' ? '[&>:last-child]:caret' : ''}`}
      >
        {waiting ? (
          <p className="caret">
            <span className="sr-only">{t('state.thinking')}</span>
          </p>
        ) : (
          <Markdown allowedElements={ALLOWED} unwrapDisallowed skipHtml>
            {message.text}
          </Markdown>
        )}
        {message.status === 'stopped' && <p className="text-mute">{t('assistant.stopped')}</p>}
      </div>
      <Review message={message} />
      {message.actions.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
          {message.actions.map((action, i) => (
            <Action key={i} action={action} />
          ))}
        </ul>
      )}
      {message.notice && <p className="mt-2 text-[13px] text-warn">{message.notice}</p>}
      {message.source && message.status !== 'streaming' && (
        <p className="mt-1.5 text-[12px] text-mute" data-source={message.source}>
          {t(`source.${message.source}`)}
        </p>
      )}
    </m.li>
  );
}

export function Transcript() {
  const { t } = useTranslation();
  const messages = useAssistant((s) => s.messages);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  if (!messages.length) {
    return (
      <div className="text-[17px] leading-[1.6]">
        <p>{t('assistant.greeting')}</p>
        <p className="mt-2 text-soft">{t('assistant.intro')}</p>
      </div>
    );
  }
  return (
    <div
      ref={box}
      className="transcript min-h-0 flex-1"
      tabIndex={0}
      role="region"
      aria-label={t('assistant.label')}
    >
      <ol className="flex flex-col gap-2">
        {messages.map((message) => (
          <Entry key={message.id} message={message} />
        ))}
      </ol>
    </div>
  );
}
