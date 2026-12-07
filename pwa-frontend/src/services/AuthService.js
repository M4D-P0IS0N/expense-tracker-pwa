import { supabase } from './supabaseClient.js';

let inFlightSessionPromise = null;
let cachedSessionValue = undefined;
let cachedSessionTimestamp = 0;
let cachedSupabaseGetSessionRef = null;
const SESSION_CACHE_TTL_MS = 1500;

function clearSessionMemo() {
    inFlightSessionPromise = null;
    cachedSessionValue = undefined;
    cachedSessionTimestamp = 0;
}

export const AuthService = {
    clearSessionCache() {
        clearSessionMemo();
    },

    // 1. Criar Nova Conta
    async signUp(email, password) {
        try {
            clearSessionMemo();
            const { data, error } = await supabase.auth.signUp({
                email,
                password,
                options: {
                    // Impede o redirecionamento automático que quebra o PWA às vezes em dev.
                    emailRedirectTo: window.location.origin
                }
            });
            if (error) throw error;
            cachedSessionValue = data.session || null;
            cachedSessionTimestamp = Date.now();
            cachedSupabaseGetSessionRef = supabase?.auth?.getSession || null;
            return { user: data.user, session: data.session };
        } catch (error) {
            console.error("SignUp Error:", error.message);
            throw error;
        }
    },

    // 2. Login
    async signIn(email, password) {
        try {
            clearSessionMemo();
            const { data, error } = await supabase.auth.signInWithPassword({
                email,
                password
            });
            if (error) throw error;
            cachedSessionValue = data.session || null;
            cachedSessionTimestamp = Date.now();
            cachedSupabaseGetSessionRef = supabase?.auth?.getSession || null;
            return { user: data.user, session: data.session };
        } catch (error) {
            console.error("SignIn Error:", error.message);
            throw error;
        }
    },

    // 3. Logout
    async signOut() {
        try {
            clearSessionMemo();
            const { error } = await supabase.auth.signOut();
            if (error) throw error;
        } catch (error) {
            console.error("SignOut Error:", error.message);
            throw error;
        }
    },

    // 4. Recuperar Senha (Envia email mágico)
    async resetPassword(email) {
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(email, {
                redirectTo: `${window.location.origin}/login.html?reset=true`
            });
            if (error) throw error;
        } catch (error) {
            console.error("ResetPassword Error:", error.message);
            throw error;
        }
    },

    // 5. Obter sessão atual (deduplica chamadas concorrentes para evitar fila em navigator.locks)
    async getSession() {
        try {
            const currentFnRef = supabase?.auth?.getSession || null;
            if (currentFnRef !== cachedSupabaseGetSessionRef) {
                clearSessionMemo();
                cachedSupabaseGetSessionRef = currentFnRef;
            }

            const now = Date.now();
            if (cachedSessionValue !== undefined && (now - cachedSessionTimestamp) < SESSION_CACHE_TTL_MS) {
                return cachedSessionValue;
            }

            if (inFlightSessionPromise) {
                return await inFlightSessionPromise;
            }

            inFlightSessionPromise = (async () => {
                const { data, error } = await supabase.auth.getSession();
                if (error) throw error;
                cachedSessionValue = data.session;
                cachedSessionTimestamp = Date.now();
                return data.session;
            })();

            try {
                return await inFlightSessionPromise;
            } finally {
                inFlightSessionPromise = null;
            }
        } catch (error) {
            clearSessionMemo();
            console.error("GetSession Error:", error.message);
            return null;
        }
    },

    // 6. Listener para reatividade (ex: deslogar se session expirar em outra aba)
    onAuthStateChange(callback) {
        return supabase.auth.onAuthStateChange((event, session) => {
            cachedSessionValue = session || null;
            cachedSessionTimestamp = Date.now();
            cachedSupabaseGetSessionRef = supabase?.auth?.getSession || null;
            callback(event, session);
        });
    }
};
