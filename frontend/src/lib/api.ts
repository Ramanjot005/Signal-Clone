import { env } from "@/lib/env";
import type {
  Attachment,
  AuthResponse,
  Contact,
  Conversation,
  Message,
  MessagesPage,
  OtpRequestResponse,
  OtpVerifyResponse,
  Reaction,
  User,
  WsTicketResponse,
} from "@/types";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function resolveMediaUrl(
  path: string | null | undefined
): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  return `${env.apiUrl}${path}`;
}

async function apiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const isFormData = init.body instanceof FormData;
  const headers = new Headers(init.headers);
  if (!isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${env.apiUrl}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : null;

  if (!response.ok) {
    const detail =
      data && typeof data.detail === "string"
        ? data.detail
        : `Request failed with status ${response.status}`;
    throw new ApiError(detail, response.status);
  }

  return data as T;
}

export const authApi = {
  requestOtp(identifier: string) {
    return apiRequest<OtpRequestResponse>("/api/v1/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ identifier, purpose: "register" }),
    });
  },
  verifyOtp(challenge_id: string, code: string) {
    return apiRequest<OtpVerifyResponse>("/api/v1/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ challenge_id, code }),
    });
  },
  register(payload: {
    username?: string;
    phone_number?: string;
    password: string;
    display_name: string;
    about?: string;
    verification_token: string;
  }) {
    return apiRequest<AuthResponse>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  login(identifier: string, password: string) {
    return apiRequest<AuthResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier, password }),
    });
  },
  logout() {
    return apiRequest<{ detail: string }>("/api/v1/auth/logout", {
      method: "POST",
    });
  },
  me() {
    return apiRequest<User>("/api/v1/auth/me");
  },
  updateProfile(payload: { display_name?: string; about?: string }) {
    return apiRequest<User>("/api/v1/auth/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  uploadAvatar(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    return apiRequest<User>("/api/v1/auth/me/avatar", {
      method: "POST",
      body: formData,
    });
  },
  createWsTicket() {
    return apiRequest<WsTicketResponse>("/api/v1/auth/ws-ticket", {
      method: "POST",
    });
  },
};

export const usersApi = {
  search(query: string) {
    const params = new URLSearchParams({ q: query });
    return apiRequest<User[]>(`/api/v1/users/search?${params.toString()}`);
  },
};

export const contactsApi = {
  list() {
    return apiRequest<Contact[]>("/api/v1/contacts");
  },
  add(payload: {
    contact_user_id?: string;
    identifier?: string;
    nickname?: string;
  }) {
    return apiRequest<Contact>("/api/v1/contacts", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  update(
    contactId: string,
    payload: { nickname?: string; is_blocked?: boolean }
  ) {
    return apiRequest<Contact>(`/api/v1/contacts/${contactId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  remove(contactId: string) {
    return apiRequest<void>(`/api/v1/contacts/${contactId}`, {
      method: "DELETE",
    });
  },
};

export const conversationsApi = {
  list() {
    return apiRequest<Conversation[]>("/api/v1/conversations");
  },
  get(conversationId: string) {
    return apiRequest<Conversation>(`/api/v1/conversations/${conversationId}`);
  },
  createDirect(peerUserId: string) {
    return apiRequest<Conversation>("/api/v1/conversations/direct", {
      method: "POST",
      body: JSON.stringify({ peer_user_id: peerUserId }),
    });
  },
  createGroup(payload: {
    name: string;
    description?: string;
    member_ids: string[];
  }) {
    return apiRequest<Conversation>("/api/v1/conversations/group", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateGroup(
    conversationId: string,
    payload: { name?: string; description?: string }
  ) {
    return apiRequest<Conversation>(
      `/api/v1/conversations/${conversationId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    );
  },
  uploadGroupAvatar(conversationId: string, file: File) {
    const formData = new FormData();
    formData.append("file", file);
    return apiRequest<Conversation>(
      `/api/v1/conversations/${conversationId}/avatar`,
      {
        method: "POST",
        body: formData,
      }
    );
  },
  addMembers(conversationId: string, userIds: string[]) {
    return apiRequest<Conversation>(
      `/api/v1/conversations/${conversationId}/members`,
      {
        method: "POST",
        body: JSON.stringify({ user_ids: userIds }),
      }
    );
  },
  updateMemberRole(
    conversationId: string,
    userId: string,
    role: "admin" | "member"
  ) {
    return apiRequest<Conversation>(
      `/api/v1/conversations/${conversationId}/members/${userId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ role }),
      }
    );
  },
  removeMember(conversationId: string, userId: string) {
    return apiRequest<{
      removed_user_id: string;
      conversation: Conversation | null;
    }>(`/api/v1/conversations/${conversationId}/members/${userId}`, {
      method: "DELETE",
    });
  },
  setDisappearingTimer(conversationId: string, timerSeconds: number | null) {
    return apiRequest<Conversation>(
      `/api/v1/conversations/${conversationId}/disappearing`,
      {
        method: "PATCH",
        body: JSON.stringify({ timer_seconds: timerSeconds }),
      }
    );
  },
};

export const messagesApi = {
  list(conversationId: string, beforeId?: string, limit = 50) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (beforeId) params.set("before_id", beforeId);
    return apiRequest<MessagesPage>(
      `/api/v1/conversations/${conversationId}/messages?${params.toString()}`
    );
  },
  send(
    conversationId: string,
    payload: {
      content?: string;
      client_msg_id?: string;
      reply_to_id?: string;
      attachment_ids?: string[];
    }
  ) {
    return apiRequest<Message>(
      `/api/v1/conversations/${conversationId}/messages`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },
  markRead(conversationId: string, upToMessageId?: string) {
    return apiRequest<{ marked_read: number }>(
      `/api/v1/conversations/${conversationId}/read`,
      {
        method: "POST",
        body: JSON.stringify({ up_to_message_id: upToMessageId ?? null }),
      }
    );
  },
  toggleReaction(messageId: string, emoji: string) {
    return apiRequest<Reaction[]>(`/api/v1/messages/${messageId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    });
  },
  edit(messageId: string, content: string) {
    return apiRequest<Message>(`/api/v1/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    });
  },
  remove(messageId: string) {
    return apiRequest<Message>(`/api/v1/messages/${messageId}`, {
      method: "DELETE",
    });
  },
  search(query: string, conversationId?: string) {
    const params = new URLSearchParams({ q: query });
    if (conversationId) params.set("conversation_id", conversationId);
    return apiRequest<Message[]>(
      `/api/v1/messages/search?${params.toString()}`
    );
  },
};

export const attachmentsApi = {
  upload(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    return apiRequest<Attachment>("/api/v1/attachments", {
      method: "POST",
      body: formData,
    });
  },
};
