"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "@/components/providers/auth-provider";
import { ApiError, conversationsApi, messagesApi } from "@/lib/api";
import { getConversationTitle } from "@/lib/conversation-helpers";
import { SignalWebSocketClient } from "@/lib/ws-client";
import type {
  Attachment,
  Conversation,
  Message,
  MessageStatus,
  Reaction,
  WsConnectionStatus,
  WsServerEvent,
} from "@/types";

export interface ToastItem {
  id: string;
  title: string;
  body: string;
  conversationId?: string;
  variant?: "info" | "error";
}

interface PaginationState {
  nextCursor: string | null;
  hasMore: boolean;
  loading: boolean;
}

interface ChatContextValue {
  conversations: Conversation[];
  loadingConversations: boolean;
  activeConversationId: string | null;
  activeConversation: Conversation | null;
  messagesByConv: Record<string, Message[]>;
  paginationByConv: Record<string, PaginationState>;
  typingByConv: Record<string, string[]>;
  wsStatus: WsConnectionStatus;
  toasts: ToastItem[];
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastItem, "id">) => void;
  selectConversation: (conversationId: string | null) => Promise<void>;
  loadOlderMessages: (conversationId: string) => Promise<void>;
  refreshConversations: () => Promise<void>;
  openDirectChat: (peerUserId: string) => Promise<Conversation>;
  createGroupChat: (payload: {
    name: string;
    description?: string;
    member_ids: string[];
  }) => Promise<Conversation>;
  upsertConversation: (conv: Conversation) => void;
  removeConversationLocal: (conversationId: string) => void;
  sendMessage: (
    conversationId: string,
    payload: {
      content?: string;
      attachments?: Attachment[];
      replyTo?: Message | null;
    }
  ) => Promise<void>;
  sendTyping: (conversationId: string, isTyping: boolean) => void;
  toggleReaction: (messageId: string, emoji: string) => Promise<void>;
  editMessage: (messageId: string, content: string) => Promise<void>;
  deleteMessage: (messageId: string) => Promise<void>;
  setDisappearingTimer: (
    conversationId: string,
    timerSeconds: number | null
  ) => Promise<void>;
}

const ChatContext = createContext<ChatContextValue | null>(null);

function sortConversations(list: Conversation[]): Conversation[] {
  return [...list].sort((a, b) => {
    const tA = new Date(a.last_message_at ?? a.created_at).getTime();
    const tB = new Date(b.last_message_at ?? b.created_at).getTime();
    return tB - tA;
  });
}

function mergeMessage(existing: Message[], incoming: Message): Message[] {
  const byIdIdx = existing.findIndex((m) => m.id === incoming.id);
  if (byIdIdx !== -1) {
    const next = [...existing];
    next[byIdIdx] = incoming;
    return next;
  }
  if (incoming.client_msg_id) {
    const byClientIdx = existing.findIndex(
      (m) => m.client_msg_id && m.client_msg_id === incoming.client_msg_id
    );
    if (byClientIdx !== -1) {
      const next = [...existing];
      next[byClientIdx] = incoming;
      return next;
    }
  }
  return [...existing, incoming].sort(
    (a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const currentUserId = user?.id ?? "";

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [messagesByConv, setMessagesByConv] = useState<
    Record<string, Message[]>
  >({});
  const [paginationByConv, setPaginationByConv] = useState<
    Record<string, PaginationState>
  >({});
  const [typingByConv, setTypingByConv] = useState<Record<string, string[]>>(
    {}
  );
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>("connecting");
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const wsRef = useRef<SignalWebSocketClient | null>(null);
  const activeConvRef = useRef<string | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);
  const messagesByConvRef = useRef<Record<string, Message[]>>({});
  const paginationByConvRef = useRef<Record<string, PaginationState>>({});
  const hasConnectedOnceRef = useRef(false);
  const typingTimersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    activeConvRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    messagesByConvRef.current = messagesByConv;
  }, [messagesByConv]);

  useEffect(() => {
    paginationByConvRef.current = paginationByConv;
  }, [paginationByConv]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshConversations = useCallback(async () => {
    try {
      const list = await conversationsApi.list();
      setConversations(sortConversations(list));
    } catch {
      // Keep current list on transient error
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  const loadMessagesForConversation = useCallback(
    async (conversationId: string, markReadAfter = true) => {
      setPaginationByConv((prev) => ({
        ...prev,
        [conversationId]: {
          nextCursor: prev[conversationId]?.nextCursor ?? null,
          hasMore: prev[conversationId]?.hasMore ?? false,
          loading: true,
        },
      }));
      try {
        const page = await messagesApi.list(conversationId, undefined, 50);
        setMessagesByConv((prev) => ({
          ...prev,
          [conversationId]: page.items,
        }));
        setPaginationByConv((prev) => ({
          ...prev,
          [conversationId]: {
            nextCursor: page.next_cursor,
            hasMore: page.has_more,
            loading: false,
          },
        }));

        if (markReadAfter && page.items.length > 0) {
          const lastMsg = page.items[page.items.length - 1];
          const sentOverWs = wsRef.current?.send("message.read", {
            conversation_id: conversationId,
            up_to_message_id: lastMsg.id,
          });
          if (!sentOverWs) {
            await messagesApi.markRead(conversationId, lastMsg.id).catch(() => {});
          }
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId ? { ...c, unread_count: 0 } : c
            )
          );
        }
      } catch (err) {
        setPaginationByConv((prev) => ({
          ...prev,
          [conversationId]: {
            nextCursor: null,
            hasMore: false,
            loading: false,
          },
        }));
        pushToast({
          title: "Could not load messages",
          body:
            err instanceof ApiError ? err.message : "Check your connection.",
          variant: "error",
        });
      }
    },
    [pushToast]
  );

  const selectConversation = useCallback(
    async (conversationId: string | null) => {
      setActiveConversationId(conversationId);
      if (!conversationId) return;

      const existing = messagesByConvRef.current[conversationId];
      if (!existing) {
        await loadMessagesForConversation(conversationId, true);
        return;
      }

      const lastMsg = existing[existing.length - 1];
      if (lastMsg) {
        const sentOverWs = wsRef.current?.send("message.read", {
          conversation_id: conversationId,
          up_to_message_id: lastMsg.id,
        });
        if (!sentOverWs) {
          await messagesApi.markRead(conversationId, lastMsg.id).catch(() => {});
        }
      }
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId ? { ...c, unread_count: 0 } : c
        )
      );
    },
    [loadMessagesForConversation]
  );

  const loadOlderMessages = useCallback(async (conversationId: string) => {
    const pag = paginationByConvRef.current[conversationId];
    if (!pag || !pag.hasMore || pag.loading || !pag.nextCursor) return;

    setPaginationByConv((prev) => ({
      ...prev,
      [conversationId]: { ...pag, loading: true },
    }));
    try {
      const page = await messagesApi.list(
        conversationId,
        pag.nextCursor,
        50
      );
      setMessagesByConv((prev) => ({
        ...prev,
        [conversationId]: [...page.items, ...(prev[conversationId] ?? [])],
      }));
      setPaginationByConv((prev) => ({
        ...prev,
        [conversationId]: {
          nextCursor: page.next_cursor,
          hasMore: page.has_more,
          loading: false,
        },
      }));
    } catch {
      setPaginationByConv((prev) => ({
        ...prev,
        [conversationId]: { ...pag, loading: false },
      }));
    }
  }, []);

  const upsertConversation = useCallback((conv: Conversation) => {
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === conv.id);
      const next = exists
        ? prev.map((c) => (c.id === conv.id ? conv : c))
        : [conv, ...prev];
      return sortConversations(next);
    });
  }, []);

  const removeConversationLocal = useCallback((conversationId: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== conversationId));
    setActiveConversationId((prev) =>
      prev === conversationId ? null : prev
    );
  }, []);

  const openDirectChat = useCallback(
    async (peerUserId: string) => {
      const conv = await conversationsApi.createDirect(peerUserId);
      upsertConversation(conv);
      await selectConversation(conv.id);
      return conv;
    },
    [selectConversation, upsertConversation]
  );

  const createGroupChat = useCallback(
    async (payload: {
      name: string;
      description?: string;
      member_ids: string[];
    }) => {
      const conv = await conversationsApi.createGroup(payload);
      upsertConversation(conv);
      await selectConversation(conv.id);
      return conv;
    },
    [selectConversation, upsertConversation]
  );

  const sendMessage = useCallback(
    async (
      conversationId: string,
      payload: {
        content?: string;
        attachments?: Attachment[];
        replyTo?: Message | null;
      }
    ) => {
      if (!user) return;
      const clientMsgId = crypto.randomUUID();
      const attachments = payload.attachments ?? [];
      const cleanedContent = payload.content?.trim() || null;
      if (!cleanedContent && attachments.length === 0) return;

      const optimistic: Message = {
        id: `optimistic-${clientMsgId}`,
        conversation_id: conversationId,
        sender_id: user.id,
        sender_name: user.display_name,
        sender_avatar_url: user.avatar_url,
        client_msg_id: clientMsgId,
        message_type:
          attachments.length > 0 && !cleanedContent ? "attachment" : "text",
        content: cleanedContent,
        reply_to_id: payload.replyTo?.id ?? null,
        reply_to: payload.replyTo
          ? {
              id: payload.replyTo.id,
              sender_id: payload.replyTo.sender_id,
              sender_name: payload.replyTo.sender_name,
              content: payload.replyTo.content,
              message_type: payload.replyTo.message_type,
            }
          : null,
        is_deleted: false,
        created_at: new Date().toISOString(),
        edited_at: null,
        status: "sending",
        receipts: [],
        attachments,
        reactions: [],
      };

      setMessagesByConv((prev) => ({
        ...prev,
        [conversationId]: [...(prev[conversationId] ?? []), optimistic],
      }));
      setConversations((prev) =>
        sortConversations(
          prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  last_message: optimistic,
                  last_message_at: optimistic.created_at,
                }
              : c
          )
        )
      );

      const sentOverWs = wsRef.current?.send("message.send", {
        conversation_id: conversationId,
        client_msg_id: clientMsgId,
        content: cleanedContent,
        reply_to_id: payload.replyTo?.id ?? null,
        attachment_ids: attachments.map((a) => a.id),
      });

      if (!sentOverWs) {
        try {
          const saved = await messagesApi.send(conversationId, {
            content: cleanedContent ?? undefined,
            client_msg_id: clientMsgId,
            reply_to_id: payload.replyTo?.id ?? undefined,
            attachment_ids: attachments.map((a) => a.id),
          });
          setMessagesByConv((prev) => ({
            ...prev,
            [conversationId]: mergeMessage(prev[conversationId] ?? [], saved),
          }));
          setConversations((prev) =>
            sortConversations(
              prev.map((c) =>
                c.id === conversationId
                  ? {
                      ...c,
                      last_message: saved,
                      last_message_at: saved.created_at,
                    }
                  : c
              )
            )
          );
        } catch (err) {
          setMessagesByConv((prev) => ({
            ...prev,
            [conversationId]: (prev[conversationId] ?? []).filter(
              (m) => m.client_msg_id !== clientMsgId
            ),
          }));
          void refreshConversations();
          pushToast({
            title: "Message failed to send",
            body:
              err instanceof ApiError
                ? err.message
                : "Please check your connection.",
            variant: "error",
          });
        }
      }
    },
    [pushToast, refreshConversations, user]
  );

  const sendTyping = useCallback((conversationId: string, isTyping: boolean) => {
    wsRef.current?.send(isTyping ? "typing.start" : "typing.stop", {
      conversation_id: conversationId,
    });
  }, []);

  const toggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      const sentOverWs = wsRef.current?.send("reaction.toggle", {
        message_id: messageId,
        emoji,
      });
      if (!sentOverWs) {
        try {
          const updatedReactions = await messagesApi.toggleReaction(
            messageId,
            emoji
          );
          setMessagesByConv((prev) => {
            const next = { ...prev };
            for (const [convId, msgs] of Object.entries(next)) {
              if (msgs.some((m) => m.id === messageId)) {
                next[convId] = msgs.map((m) =>
                  m.id === messageId ? { ...m, reactions: updatedReactions } : m
                );
              }
            }
            return next;
          });
        } catch (err) {
          pushToast({
            title: "Reaction failed",
            body: err instanceof ApiError ? err.message : "Could not react.",
            variant: "error",
          });
        }
      }
    },
    [pushToast]
  );

  const applyUpdatedMessage = useCallback((updated: Message) => {
    setMessagesByConv((prev) => {
      const existing = prev[updated.conversation_id];
      if (!existing) return prev;
      return {
        ...prev,
        [updated.conversation_id]: mergeMessage(existing, updated),
      };
    });
    setConversations((prev) =>
      prev.map((c) =>
        c.id === updated.conversation_id && c.last_message?.id === updated.id
          ? { ...c, last_message: updated }
          : c
      )
    );
  }, []);

  const editMessage = useCallback(
    async (messageId: string, content: string) => {
      const cleaned = content.trim();
      if (!cleaned) return;
      const sentOverWs = wsRef.current?.send("message.edit", {
        message_id: messageId,
        content: cleaned,
      });
      if (!sentOverWs) {
        try {
          const updated = await messagesApi.edit(messageId, cleaned);
          applyUpdatedMessage(updated);
        } catch (err) {
          pushToast({
            title: "Edit failed",
            body:
              err instanceof ApiError
                ? err.message
                : "Could not edit message.",
            variant: "error",
          });
        }
      }
    },
    [applyUpdatedMessage, pushToast]
  );

  const deleteMessage = useCallback(
    async (messageId: string) => {
      const sentOverWs = wsRef.current?.send("message.delete", {
        message_id: messageId,
      });
      if (!sentOverWs) {
        try {
          const updated = await messagesApi.remove(messageId);
          applyUpdatedMessage(updated);
        } catch (err) {
          pushToast({
            title: "Delete failed",
            body:
              err instanceof ApiError
                ? err.message
                : "Could not delete message.",
            variant: "error",
          });
        }
      }
    },
    [applyUpdatedMessage, pushToast]
  );

  const setDisappearingTimer = useCallback(
    async (conversationId: string, timerSeconds: number | null) => {
      try {
        const updated = await conversationsApi.setDisappearingTimer(
          conversationId,
          timerSeconds
        );
        upsertConversation(updated);
      } catch (err) {
        pushToast({
          title: "Timer update failed",
          body:
            err instanceof ApiError
              ? err.message
              : "Could not update disappearing messages timer.",
          variant: "error",
        });
      }
    },
    [pushToast, upsertConversation]
  );

  // Handle incoming WS events
  const handleWsEvent = useCallback(
    (event: WsServerEvent) => {
      const { type, data } = event;

      if (type === "connection.ready") {
        if (hasConnectedOnceRef.current) {
          void refreshConversations();
          if (activeConvRef.current) {
            void loadMessagesForConversation(activeConvRef.current, true);
          }
        }
        hasConnectedOnceRef.current = true;
        return;
      }

      if (type === "message.ack") {
        const msg = data.message as Message | undefined;
        if (!msg) return;
        setMessagesByConv((prev) => ({
          ...prev,
          [msg.conversation_id]: mergeMessage(
            prev[msg.conversation_id] ?? [],
            msg
          ),
        }));
        setConversations((prev) =>
          sortConversations(
            prev.map((c) =>
              c.id === msg.conversation_id
                ? { ...c, last_message: msg, last_message_at: msg.created_at }
                : c
            )
          )
        );
        return;
      }

      if (type === "message.new") {
        const msg = data.message as Message | undefined;
        if (!msg) return;
        const convId = msg.conversation_id;
        const isCurrentlyViewing =
          activeConvRef.current === convId &&
          typeof document !== "undefined" &&
          document.visibilityState === "visible";

        setMessagesByConv((prev) => {
          if (!prev[convId] && activeConvRef.current !== convId) {
            return prev;
          }
          return {
            ...prev,
            [convId]: mergeMessage(prev[convId] ?? [], msg),
          };
        });

        const knownConv = conversationsRef.current.find(
          (c) => c.id === convId
        );
        if (!knownConv) {
          void conversationsApi
            .get(convId)
            .then((fetched) => {
              upsertConversation(fetched);
            })
            .catch(() => {});
        } else {
          setConversations((prev) =>
            sortConversations(
              prev.map((c) => {
                if (c.id !== convId) return c;
                return {
                  ...c,
                  last_message: msg,
                  last_message_at: msg.created_at,
                  unread_count: isCurrentlyViewing
                    ? 0
                    : c.unread_count + (msg.sender_id === currentUserId ? 0 : 1),
                };
              })
            )
          );
        }

        if (msg.sender_id && msg.sender_id !== currentUserId) {
          if (isCurrentlyViewing) {
            wsRef.current?.send("message.read", {
              conversation_id: convId,
              up_to_message_id: msg.id,
            });
          } else {
            wsRef.current?.send("message.delivered", {
              conversation_id: convId,
              message_ids: [msg.id],
            });
            const title = knownConv
              ? getConversationTitle(knownConv, currentUserId)
              : msg.sender_name;
            pushToast({
              title,
              body: msg.content || "Sent an attachment",
              conversationId: convId,
            });
          }
        }
        return;
      }

      if (type === "receipt.update") {
        const convId = data.conversation_id as string;
        const messageIds = (data.message_ids as string[]) ?? [];
        const newStatus = data.status as MessageStatus;
        const idSet = new Set(messageIds);

        setMessagesByConv((prev) => {
          const list = prev[convId];
          if (!list) return prev;
          return {
            ...prev,
            [convId]: list.map((m) =>
              idSet.has(m.id) ? { ...m, status: newStatus } : m
            ),
          };
        });

        setConversations((prev) =>
          prev.map((c) => {
            if (
              c.id === convId &&
              c.last_message &&
              idSet.has(c.last_message.id)
            ) {
              return {
                ...c,
                last_message: { ...c.last_message, status: newStatus },
              };
            }
            return c;
          })
        );
        return;
      }

      if (type === "typing.update") {
        const convId = data.conversation_id as string;
        const typingUserId = data.user_id as string;
        const isTyping = Boolean(data.is_typing);
        const timerKey = `${convId}:${typingUserId}`;

        if (typingTimersRef.current[timerKey]) {
          window.clearTimeout(typingTimersRef.current[timerKey]);
          delete typingTimersRef.current[timerKey];
        }

        setTypingByConv((prev) => {
          const current = prev[convId] ?? [];
          if (isTyping) {
            if (current.includes(typingUserId)) return prev;
            return { ...prev, [convId]: [...current, typingUserId] };
          }
          return {
            ...prev,
            [convId]: current.filter((id) => id !== typingUserId),
          };
        });

        if (isTyping) {
          typingTimersRef.current[timerKey] = window.setTimeout(() => {
            setTypingByConv((prev) => ({
              ...prev,
              [convId]: (prev[convId] ?? []).filter(
                (id) => id !== typingUserId
              ),
            }));
          }, 5000);
        }
        return;
      }

      if (type === "presence.update") {
        const targetId = data.user_id as string;
        const isOnline = Boolean(data.is_online);
        const lastSeenAt = (data.last_seen_at as string) ?? null;

        setConversations((prev) =>
          prev.map((c) => ({
            ...c,
            members: c.members.map((m) =>
              m.user_id === targetId
                ? {
                    ...m,
                    user: {
                      ...m.user,
                      is_online: isOnline,
                      last_seen_at: lastSeenAt,
                    },
                  }
                : m
            ),
          }))
        );
        return;
      }

      if (type === "reaction.update") {
        const convId = data.conversation_id as string;
        const messageId = data.message_id as string;
        const reactions = (data.reactions as Reaction[]) ?? [];

        setMessagesByConv((prev) => {
          const list = prev[convId];
          if (!list) return prev;
          return {
            ...prev,
            [convId]: list.map((m) =>
              m.id === messageId ? { ...m, reactions } : m
            ),
          };
        });
        return;
      }

      if (type === "message.updated") {
        const msg = data.message as Message | undefined;
        if (msg) {
          applyUpdatedMessage(msg);
        }
        return;
      }

      if (type === "conversation.updated") {
        const conv = data.conversation as Conversation | undefined;
        if (conv) {
          upsertConversation(conv);
        }
        return;
      }

      if (type === "conversation.removed") {
        const convId = data.conversation_id as string;
        removeConversationLocal(convId);
        return;
      }

      if (type === "error") {
        const failedClientMsgId = data.client_msg_id as string | undefined;
        if (failedClientMsgId) {
          setMessagesByConv((prev) => {
            const next: Record<string, Message[]> = {};
            for (const [cid, list] of Object.entries(prev)) {
              next[cid] = list.filter(
                (m) => m.client_msg_id !== failedClientMsgId
              );
            }
            return next;
          });
          void refreshConversations();
        }
        pushToast({
          title: "Message not delivered",
          body: String(data.detail ?? "WebSocket error"),
          variant: "error",
        });
      }
    },
    [
      applyUpdatedMessage,
      currentUserId,
      loadMessagesForConversation,
      pushToast,
      refreshConversations,
      removeConversationLocal,
      upsertConversation,
    ]
  );

  // Initial load + WebSocket connection
  useEffect(() => {
    let active = true;
    conversationsApi
      .list()
      .then((list) => {
        if (active) {
          setConversations(sortConversations(list));
        }
      })
      .catch(() => {
        // Keep empty/existing list on transient failure
      })
      .finally(() => {
        if (active) {
          setLoadingConversations(false);
        }
      });

    const wsClient = new SignalWebSocketClient({
      onStatusChange: setWsStatus,
      onEvent: handleWsEvent,
    });
    wsRef.current = wsClient;
    wsClient.start();

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      const activeId = activeConvRef.current;
      if (!activeId) return;
      const msgs = messagesByConvRef.current[activeId] ?? [];
      const tail = msgs[msgs.length - 1];
      const activeConv = conversationsRef.current.find((c) => c.id === activeId);
      if (tail && activeConv && activeConv.unread_count > 0) {
        const sent = wsClient.send("message.read", {
          conversation_id: activeId,
          up_to_message_id: tail.id,
        });
        if (!sent) {
          void messagesApi.markRead(activeId, tail.id).catch(() => {});
        }
        setConversations((prev) =>
          prev.map((c) =>
            c.id === activeId ? { ...c, unread_count: 0 } : c
          )
        );
      }
    };

    const handlePageHide = () => {
      wsClient.stop();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);

    const timers = typingTimersRef.current;
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      wsClient.stop();
      wsRef.current = null;
      Object.values(timers).forEach((t) => window.clearTimeout(t));
    };
  }, [handleWsEvent]);

  // Single-timer pruning for disappearing messages (avoids background polling)
  useEffect(() => {
    const pruneAndSchedule = () => {
      const now = Date.now();
      let earliestNextMs = Infinity;
      let shouldPruneMessages = false;
      let shouldRefreshConversations = false;

      for (const msgs of Object.values(messagesByConv)) {
        for (const m of msgs) {
          if (!m.expires_at) continue;
          const expMs = new Date(m.expires_at).getTime();
          if (expMs <= now) {
            shouldPruneMessages = true;
          } else if (expMs < earliestNextMs) {
            earliestNextMs = expMs;
          }
        }
      }

      for (const conv of conversations) {
        const expStr = conv.last_message?.expires_at;
        if (!expStr) continue;
        const expMs = new Date(expStr).getTime();
        if (expMs <= now) {
          shouldRefreshConversations = true;
        } else if (expMs < earliestNextMs) {
          earliestNextMs = expMs;
        }
      }

      if (shouldPruneMessages) {
        setMessagesByConv((prev) => {
          let changed = false;
          const next: Record<string, Message[]> = {};
          for (const [cid, list] of Object.entries(prev)) {
            const filtered = list.filter(
              (m) => !m.expires_at || new Date(m.expires_at).getTime() > now
            );
            if (filtered.length !== list.length) changed = true;
            next[cid] = filtered;
          }
          return changed ? next : prev;
        });
      }

      if (shouldRefreshConversations) {
        void refreshConversations();
      }

      return earliestNextMs;
    };

    const earliest = pruneAndSchedule();
    if (!Number.isFinite(earliest)) return;

    const delay = Math.min(Math.max(100, earliest - Date.now() + 75), 2147483647);
    const timer = window.setTimeout(() => {
      pruneAndSchedule();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [conversations, messagesByConv, refreshConversations]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const contextValue = useMemo<ChatContextValue>(
    () => ({
      conversations,
      loadingConversations,
      activeConversationId,
      activeConversation,
      messagesByConv,
      paginationByConv,
      typingByConv,
      wsStatus,
      toasts,
      dismissToast,
      pushToast,
      selectConversation,
      loadOlderMessages,
      refreshConversations,
      openDirectChat,
      createGroupChat,
      upsertConversation,
      removeConversationLocal,
      sendMessage,
      sendTyping,
      toggleReaction,
      editMessage,
      deleteMessage,
      setDisappearingTimer,
    }),
    [
      conversations,
      loadingConversations,
      activeConversationId,
      activeConversation,
      messagesByConv,
      paginationByConv,
      typingByConv,
      wsStatus,
      toasts,
      dismissToast,
      pushToast,
      selectConversation,
      loadOlderMessages,
      refreshConversations,
      openDirectChat,
      createGroupChat,
      upsertConversation,
      removeConversationLocal,
      sendMessage,
      sendTyping,
      toggleReaction,
      editMessage,
      deleteMessage,
      setDisappearingTimer,
    ]
  );

  return (
    <ChatContext.Provider value={contextValue}>
      {children}
    </ChatContext.Provider>
  );
}

export function useChat(): ChatContextValue {
  const ctx = useContext(ChatContext);
  if (!ctx) {
    throw new Error("useChat must be used within ChatProvider");
  }
  return ctx;
}
