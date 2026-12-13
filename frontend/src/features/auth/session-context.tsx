import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { getSession, type AuthSession } from './auth.api';

const SESSION_HINT_COOKIE = 'ecobike_session_hint';
const PROTECTED_PATH_PREFIXES = ['/account', '/change-password', '/management'];

export function hasSessionHintCookie(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie
    .split(';')
    .some((part) => part.trim().startsWith(`${SESSION_HINT_COOKIE}=`));
}

export function clearSessionHintCookie(): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${SESSION_HINT_COOKIE}=; Max-Age=0; path=/; SameSite=Lax`;
}

export function isProtectedSessionPath(pathname: string): boolean {
  return PROTECTED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export type SessionStatus = 'checking' | 'authenticated' | 'unauthenticated' | 'error';

export interface SessionState {
  status: SessionStatus;
  session: AuthSession | null;
  error: string;
}

export interface SessionContextValue extends SessionState {
  refreshSession: () => Promise<SessionState>;
  markUnauthenticated: () => void;
  handleAuthError: (cause: unknown) => boolean;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({
  children,
  forceInitialCheck = false,
}: {
  children: ReactNode;
  forceInitialCheck?: boolean;
}) {
  const location = useLocation();
  const initialProbeRef = useRef(
    forceInitialCheck ||
      hasSessionHintCookie() ||
      isProtectedSessionPath(location.pathname),
  );
  const [state, setState] = useState<SessionState>(() => ({
    status: initialProbeRef.current ? 'checking' : 'unauthenticated',
    session: null,
    error: '',
  }));
  const inflightRef = useRef<Promise<SessionState> | null>(null);
  const mountedRef = useRef(true);
  const lastPathnameRef = useRef(location.pathname);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshSession = useCallback(async (): Promise<SessionState> => {
    if (inflightRef.current) {
      return inflightRef.current;
    }

    setState((current) => ({
      status: 'checking',
      session: current.status === 'authenticated' ? current.session : null,
      error: '',
    }));

    const promise = (async (): Promise<SessionState> => {
      try {
        const session = await getSession();
        const next: SessionState = {
          status: 'authenticated',
          session,
          error: '',
        };
        if (mountedRef.current) {
          setState(next);
        }
        return next;
      } catch (cause) {
        if (cause instanceof ApiRequestError && cause.status === 401) {
          clearSessionHintCookie();
          const next: SessionState = {
            status: 'unauthenticated',
            session: null,
            error: '',
          };
          if (mountedRef.current) {
            setState(next);
          }
          return next;
        }
        const message =
          cause instanceof Error
            ? cause.message
            : 'Không thể kiểm tra trạng thái phiên đăng nhập.';
        const next: SessionState = {
          status: 'error',
          session: null,
          error: message,
        };
        if (mountedRef.current) {
          setState(next);
        }
        return next;
      } finally {
        inflightRef.current = null;
      }
    })();

    inflightRef.current = promise;
    return promise;
  }, []);

  const markUnauthenticated = useCallback(() => {
    inflightRef.current = null;
    clearSessionHintCookie();
    if (mountedRef.current) {
      setState({
        status: 'unauthenticated',
        session: null,
        error: '',
      });
    }
  }, []);

  const handleAuthError = useCallback((cause: unknown): boolean => {
    if (cause instanceof ApiRequestError && cause.status === 401) {
      markUnauthenticated();
      return true;
    }
    return false;
  }, [markUnauthenticated]);

  useEffect(() => {
    if (initialProbeRef.current) {
      void refreshSession();
    }
  }, [refreshSession]);

  useEffect(() => {
    if (lastPathnameRef.current === location.pathname) return;
    lastPathnameRef.current = location.pathname;
    if (state.status === 'unauthenticated' && hasSessionHintCookie()) {
      void refreshSession();
    }
  }, [location.pathname, state.status, refreshSession]);

  return (
    <SessionContext.Provider
      value={{
        ...state,
        refreshSession,
        markUnauthenticated,
        handleAuthError,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used inside SessionProvider.');
  }
  return ctx;
}

export function useOptionalSession(): SessionContextValue | null {
  return useContext(SessionContext);
}
