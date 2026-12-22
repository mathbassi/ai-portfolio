import { contactRequestSchema, LIMITS } from '@portfolio/shared';
import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { sendContact } from '../../services/api';
import { Section } from '../ui/Page';
import { CONTACT_GRID } from './grid';
import { EMPTY_CONTACT, useAssistant } from '../../stores/assistant';

const FIELDS = ['name', 'email', 'message'] as const;
type Field = (typeof FIELDS)[number];
const MAX: Record<Field, number> = {
  name: LIMITS.nameChars,
  email: 254,
  message: LIMITS.messageChars,
};
const box =
  'mt-2 block w-full resize-none rounded-xl bg-surface/80 p-4 text-[16px] leading-6 ring-1 ring-line outline-none focus:ring-blue aria-invalid:ring-warn';

/** The same message the assistant collects, for who prefers to fill it in. Both share the fields. */
export function ContactForm() {
  const { t } = useTranslation();
  const values = useAssistant((s) => s.contactFields);
  const [invalid, setInvalid] = useState<Field[]>([]);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const form = useRef<HTMLFormElement>(null);

  const change = (field: Field, value: string) => {
    useAssistant.setState({ contactFields: { ...values, [field]: value } });
    setInvalid((all) => all.filter((f) => f !== field));
    if (status !== 'sending') setStatus('idle');
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (status === 'sending') return;
    const request = contactRequestSchema.safeParse({ ...values, email: values.email.trim() });
    if (!request.success) {
      const wrong = FIELDS.filter((f) => request.error.issues.some((i) => i.path[0] === f));
      setInvalid(wrong);
      form.current?.querySelector<HTMLElement>(`[name="${wrong[0]}"]`)?.focus();
      return;
    }
    setStatus('sending');
    // Sent from here, so the assistant stops asking for the same message.
    useAssistant.setState({ contact: null });
    try {
      await sendContact(request.data);
      useAssistant.setState({ contactFields: EMPTY_CONTACT });
      setStatus('sent');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <Section id="contact-form" title={t('contact.formTitle')}>
      <form
        ref={form}
        noValidate
        aria-label={t('contact.formTitle')}
        onSubmit={(e) => void submit(e)}
        className={CONTACT_GRID}
      >
        {FIELDS.map((field) => {
          const wrong = invalid.includes(field);
          const props = {
            id: `contact-${field}`,
            name: field,
            required: true,
            maxLength: MAX[field],
            value: values[field],
            readOnly: status === 'sending',
            'aria-invalid': wrong,
            'aria-describedby': wrong ? `contact-${field}-error` : undefined,
            className: box,
          };
          return (
            <div key={field} className={field === 'message' ? 'col-span-full' : undefined}>
              <label htmlFor={props.id} className="block text-[14px] text-soft">
                {t(`review.${field}`)}
              </label>
              {field === 'message' ? (
                <textarea {...props} rows={6} onChange={(e) => change(field, e.target.value)} />
              ) : (
                <input
                  {...props}
                  type={field === 'email' ? 'email' : 'text'}
                  autoComplete={field}
                  onChange={(e) => change(field, e.target.value)}
                />
              )}
              {wrong && (
                <p id={`contact-${field}-error`} className="mt-2 text-[13px] text-warn">
                  {t(field === 'email' ? 'contact.invalidEmail' : 'contact.required')}
                </p>
              )}
            </div>
          );
        })}
        <div className="col-span-full flex flex-wrap items-center gap-x-6 gap-y-4">
          <button
            type="submit"
            disabled={status === 'sending'}
            className="min-h-11 rounded-full bg-ink px-7 font-semibold text-void transition-colors hover:bg-energy disabled:bg-line disabled:text-soft"
          >
            {t(status === 'sending' ? 'contact.sending' : 'contact.send')}
          </button>
          <p
            role="status"
            className={`text-[14px] ${status === 'failed' ? 'text-warn' : 'text-ink'}`}
          >
            {status === 'sent' && t('contact.sent')}
            {status === 'failed' && t('contact.failed')}
          </p>
        </div>
      </form>
    </Section>
  );
}
