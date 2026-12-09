import { KeyRound, Phone, RefreshCw } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { isApiError } from '../../services/apiClient';
import type { AuthenticatedUser } from '../../types/auth';
import { Alert } from '../common/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';

type LoginStep = 'request' | 'verify';

interface FieldErrors {
  mobile?: string;
  otp?: string;
}

interface OtpLoginFormProps {
  onSuccess?: (user: AuthenticatedUser) => void;
}

const MOBILE_VALIDATION_PATTERN = /^\+?[1-9]\d{6,14}$/;
const OTP_VALIDATION_PATTERN = /^\d{6}$/;

function normalizeMobileInput(rawMobile: string): string {
  const stripped = rawMobile.trim().replace(/[\s\-().]/g, '');
  return stripped.startsWith('00') ? `+${stripped.slice(2)}` : stripped;
}

function formatRemainingTime(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Reusable mobile OTP sign-in form supporting request, countdowns, and 6-digit verification.
 */
export function OtpLoginForm({ onSuccess }: OtpLoginFormProps) {
  const { requestOtp, verifyOtp } = useAuth();

  const [step, setStep] = useState<LoginStep>('request');
  const [mobile, setMobile] = useState<string>('');
  const [submittedMobile, setSubmittedMobile] = useState<string>('');
  const [otp, setOtp] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [cooldownEndsAt, setCooldownEndsAt] = useState<number | null>(null);
  const [expiryEndsAt, setExpiryEndsAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (cooldownEndsAt === null && expiryEndsAt === null) {
      return;
    }

    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [cooldownEndsAt, expiryEndsAt]);

  const cooldownRemainingSeconds =
    cooldownEndsAt !== null ? Math.max(0, Math.ceil((cooldownEndsAt - nowMs) / 1000)) : 0;
  const expiryRemainingSeconds =
    expiryEndsAt !== null ? Math.max(0, Math.ceil((expiryEndsAt - nowMs) / 1000)) : 0;

  function applyApiError(error: unknown, fallbackMessage: string): void {
    if (!isApiError(error)) {
      setFormError(fallbackMessage);
      return;
    }

    if (error.details && error.details.length > 0) {
      const nextFieldErrors: FieldErrors = {};
      for (const detail of error.details) {
        if (detail.field === 'mobile' && !nextFieldErrors.mobile) {
          nextFieldErrors.mobile = detail.message;
        }
        if (detail.field === 'otp' && !nextFieldErrors.otp) {
          nextFieldErrors.otp = detail.message;
        }
      }
      setFieldErrors(nextFieldErrors);
    }

    setFormError(error.message || fallbackMessage);
  }

  async function dispatchOtpChallenge(targetMobile: string): Promise<void> {
    const normalized = normalizeMobileInput(targetMobile);
    if (!MOBILE_VALIDATION_PATTERN.test(normalized)) {
      setFieldErrors({ mobile: 'Enter a valid mobile number (7 to 15 digits).' });
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      const dispatch = await requestOtp({ mobile: normalized });
      const issuedAt = Date.now();
      setNowMs(issuedAt);
      setSubmittedMobile(dispatch.mobile);
      setMobile(dispatch.mobile);
      setCooldownEndsAt(issuedAt + dispatch.resendCooldownSeconds * 1000);
      setExpiryEndsAt(issuedAt + dispatch.expiresInSeconds * 1000);
      setOtp('');
      setStep('verify');
      setStatusMessage(
        'If your mobile number is eligible, a 6-digit verification code has been sent.',
      );
    } catch (error: unknown) {
      applyApiError(error, 'Unable to request verification code. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRequestSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await dispatchOtpChallenge(mobile);
  }

  async function handleVerifySubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmedOtp = otp.trim();

    if (!OTP_VALIDATION_PATTERN.test(trimmedOtp)) {
      setFieldErrors({ otp: 'Enter the 6-digit numeric verification code.' });
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      const session = await verifyOtp({ mobile: submittedMobile, otp: trimmedOtp });
      onSuccess?.(session.user);
    } catch (error: unknown) {
      applyApiError(error, 'Unable to verify code. Please check your OTP and try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleChangeMobile(): void {
    setStep('request');
    setOtp('');
    setFieldErrors({});
    setFormError(null);
    setStatusMessage(null);
  }

  return (
    <Card padding="md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge>Mobile OTP Sign-In</Badge>
        {step === 'verify' && expiryEndsAt !== null && (
          <Badge variant={expiryRemainingSeconds > 0 ? 'neutral' : 'warning'}>
            {expiryRemainingSeconds > 0
              ? `Code expires in ${formatRemainingTime(expiryRemainingSeconds)}`
              : 'Code expired'}
          </Badge>
        )}
      </div>

      <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">
        Sign in to LocalShop
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">
        {step === 'request'
          ? 'Enter your mobile number to receive a 6-digit verification code.'
          : `Enter the 6-digit verification code sent to ${submittedMobile}.`}
      </p>

      {statusMessage && (
        <Alert variant="success" className="mt-5">
          {statusMessage}
        </Alert>
      )}

      {formError && (
        <Alert variant="error" className="mt-5">
          {formError}
        </Alert>
      )}

      {step === 'request' ? (
        <form onSubmit={handleRequestSubmit} noValidate className="mt-6 space-y-5">
          <Input
            id="otp-mobile-input"
            name="mobile"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            label="Mobile number"
            placeholder="+91 98765 43210"
            hint="Include your country code if applicable (7–15 digits)."
            error={fieldErrors.mobile}
            leadingIcon={<Phone className="h-4 w-4" aria-hidden="true" />}
            value={mobile}
            disabled={isSubmitting}
            onChange={(event) => {
              setMobile(event.target.value);
              if (fieldErrors.mobile) {
                setFieldErrors((prev) => ({ ...prev, mobile: undefined }));
              }
            }}
          />

          <Button type="submit" disabled={isSubmitting} className="w-full py-2.5">
            {isSubmitting ? 'Sending code...' : 'Send Verification Code'}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleVerifySubmit} noValidate className="mt-6 space-y-5">
          <Input
            id="otp-code-input"
            name="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            label="6-digit verification code"
            placeholder="123456"
            error={fieldErrors.otp}
            leadingIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
            value={otp}
            disabled={isSubmitting}
            onChange={(event) => {
              const digitsOnly = event.target.value.replace(/\D/g, '').slice(0, 6);
              setOtp(digitsOnly);
              if (fieldErrors.otp) {
                setFieldErrors((prev) => ({ ...prev, otp: undefined }));
              }
            }}
            className="font-mono text-base tracking-[0.3em] placeholder:tracking-normal"
          />

          <Button
            type="submit"
            disabled={isSubmitting || expiryRemainingSeconds === 0}
            className="w-full py-2.5"
          >
            {isSubmitting ? 'Verifying...' : 'Verify & Sign In'}
          </Button>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isSubmitting}
              onClick={handleChangeMobile}
            >
              Change mobile number
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSubmitting || cooldownRemainingSeconds > 0}
              onClick={() => {
                void dispatchOtpChallenge(submittedMobile);
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {cooldownRemainingSeconds > 0
                ? `Resend in ${cooldownRemainingSeconds}s`
                : 'Resend OTP'}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
