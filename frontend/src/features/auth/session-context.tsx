import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router-dom';
import { ApiRequestError, isCrossHostnameApi } from '../../services/http-client';
import { getSession, type AuthSession } from './auth.api';

const SESSION_HINT_COOKIE = 'ecobike_session_hint';
const SESSION_CHANNEL_NAME = 'ecobike_auth_sync';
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

export function shouldProbeWithoutHint(pathname: string, crossHostname: boolean): boolean {
  return crossHostname || pathname === '/login' || isProtectedSessionPath(pathname);
}

export type SessionStatus = 'checking' | 'authenticated' | 'unauthenticated' | 'error';

export interface SessionState {
  status: SessionStatus;
  session: AuthSession | null;
  error: string;
}

export interface RefreshSessionOptions {
  force?: boolean;
}

export interface SessionContextValue extends SessionState {
  refreshSession: (options?: RefreshSessionOptions) => Promise<SessionState>;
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
  const crossHostname = isCrossHostnameApi();

  const initialProbeRef = useRef(
    forceInitialCheck ||
      hasSessionHintCookie() ||
      shouldProbeWithoutHint(location.pathname, crossHostname),
  );

  const [state, setState] = useState<SessionState>(() => ({
    status: initialProbeRef.current ? 'checking' : 'unauthenticated',
    session: null,
    error: '',
  }));
  const [trackedPath, setTrackedPath] = useState(location.pathname);

  const mountedRef = useRef(true);
  const requestGenRef = useRef(0);
  const inflightRef = useRef<{ gen: number; promise: Promise<SessionState> } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const sawHintRef = useRef(hasSessionHintCookie());
  const hasProbedRef = useRef(initialProbeRef.current);
  const skipNextLoginProbeRef = useRef(false);
  const currentPathnameRef = useRef(location.pathname);
  currentPathnameRef.current = location.pathname;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const broadcastLogout = useCallback(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
      channel.postMessage({ type: 'LOGOUT' });
      channel.close();
    } catch {
      // Ignore environments that restrict BroadcastChannel
    }
  }, []);

  const applyUnauthenticatedState = useCallback((shouldBroadcast: boolean) => {
    requestGenRef.current += 1;
    inflightRef.current = null;
    sawHintRef.current = false;
    skipNextLoginProbeRef.current = true;
    clearSessionHintCookie();
    if (shouldBroadcast) {
      broadcastLogout();
    }
    if (mountedRef.current) {
      setState({
        status: 'unauthenticated',
        session: null,
        error: '',
      });
    }
  }, [broadcastLogout]);

  const refreshSession = useCallback(
    async (options?: RefreshSessionOptions): Promise<SessionState> => {
      if (!options?.force && inflightRef.current) {
        return inflightRef.current.promise;
      }

      const myGen = requestGenRef.current + 1;
      requestGenRef.current = myGen;
      hasProbedRef.current = true;

      if (mountedRef.current) {
        setState((current) => ({
          status: 'checking',
          session: options?.force ? null : current.status === 'authenticated' ? current.session : null,
          error: '',
        }));
      }

      const promise = (async (): Promise<SessionState> => {
        try {
          const session = await getSession();
          if (myGen !== requestGenRef.current) {
            return {
              status: 'unauthenticated',
              session: null,
              error: '',
            };
          }
          sawHintRef.current = hasSessionHintCookie();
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
          if (myGen !== requestGenRef.current) {
            return stateRef.current;
          }
          if (cause instanceof ApiRequestError && cause.status === 401) {
            clearSessionHintCookie();
            sawHintRef.current = false;
            if (isProtectedSessionPath(currentPathnameRef.current)) {
              skipNextLoginProbeRef.current = true;
            }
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
          if (inflightRef.current?.gen === myGen) {
            inflightRef.current = null;
          }
        }
      })();

      inflightRef.current = { gen: myGen, promise };
      return promise;
    },
    [],
  );

  const markUnauthenticated = useCallback(() => {
    skipNextLoginProbeRef.current = true;
    applyUnauthenticatedState(true);
  }, [applyUnauthenticatedState]);

  const handleAuthError = useCallback(
    (cause: unknown): boolean => {
      if (cause instanceof ApiRequestError && cause.status === 401) {
        skipNextLoginProbeRef.current = true;
        applyUnauthenticatedState(true);
        return true;
      }
      return false;
    },
    [applyUnauthenticatedState],
  );

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
    } catch {
      return;
    }
    const onMessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'LOGOUT') {
        applyUnauthenticatedState(false);
      }
    };
    channel.addEventListener('message', onMessage);
    return () => {
      channel.removeEventListener('message', onMessage);
      channel.close();
    };
  }, [applyUnauthenticatedState]);

  useEffect(() => {
    const checkHintOrExpiry = () => {
      const current = stateRef.current;
      if (current.status !== 'authenticated' || !current.session) return;
      const expired =
        Number.isFinite(Date.parse(current.session.expiresAt)) &&
        Date.now() >= Date.parse(current.session.expiresAt);
      const hintDisappeared = !crossHostname && sawHintRef.current && !hasSessionHintCookie();
      if (expired || hintDisappeared) {
        void refreshSession({ force: true });
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkHintOrExpiry();
      }
    };

    window.addEventListener('focus', checkHintOrExpiry);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', checkHintOrExpiry);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [crossHostname, refreshSession]);

  useEffect(() => {
    if (initialProbeRef.current) {
      void refreshSession();
    }
  }, [refreshSession]);

  const routeChanged = trackedPath !== location.pathname;
  const currentStatus = state.status;
  const expiredSession =
    currentStatus === 'authenticated' &&
    Boolean(state.session) &&
    Number.isFinite(Date.parse(state.session!.expiresAt)) &&
    Date.now() >= Date.parse(state.session!.expiresAt);
  const authenticatedHintGone =
    currentStatus === 'authenticated' &&
    !crossHostname &&
    sawHintRef.current &&
    !hasSessionHintCookie();

  const shouldProbeOnRouteChange =
    routeChanged &&
    ((currentStatus !== 'authenticated' &&
      !inflightRef.current &&
      (hasSessionHintCookie() ||
        isProtectedSessionPath(location.pathname) ||
        (location.pathname === '/login' && !skipNextLoginProbeRef.current) ||
        (crossHostname && !hasProbedRef.current))) ||
      expiredSession ||
      authenticatedHintGone);

  useEffect(() => {
    if (!routeChanged) return;
    setTrackedPath(location.pathname);

    if (location.pathname !== '/login') {
      skipNextLoginProbeRef.current = false;
    }

    if (shouldProbeOnRouteChange) {
      void refreshSession({
        force: expiredSession || authenticatedHintGone,
      });
    } else if (location.pathname === '/login') {
      skipNextLoginProbeRef.current = false;
    }
  }, [
    routeChanged,
    location.pathname,
    shouldProbeOnRouteChange,
    expiredSession,
    authenticatedHintGone,
    refreshSession,
  ]);

  const effectiveState: SessionState = useMemo(
    () =>
      shouldProbeOnRouteChange
        ? {
            status: 'checking',
            session: null,
            error: '',
          }
        : state,
    [shouldProbeOnRouteChange, state],
  );

  const contextValue: SessionContextValue = useMemo(
    () => ({
      ...effectiveState,
      refreshSession,
      markUnauthenticated,
      handleAuthError,
    }),
    [effectiveState, refreshSession, markUnauthenticated, handleAuthError],
  );

  return (
    <SessionContext.Provider value={contextValue}>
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
