export interface User {
  id: string;
  username: string | null;
  phone_number: string | null;
  display_name: string;
  avatar_url: string | null;
  about: string | null;
  is_verified: boolean;
  is_online: boolean;
  last_seen_at: string | null;
  created_at: string;
}

export interface Contact {
  id: string;
  contact_user_id: string;
  nickname: string | null;
  is_blocked: boolean;
  created_at: string;
  user: User;
}

export interface OtpRequestResponse {
  challenge_id: string;
  identifier: string;
  expires_in_seconds: number;
  max_attempts: number;
  resend_cooldown_seconds?: number;
  mock_otp: string | null;
}

export interface OtpVerifyResponse {
  verified: boolean;
  identifier: string;
  verification_token: string;
}

export interface AuthResponse {
  user: User;
  access_token: string;
  token_type: string;
}

export interface WsTicketResponse {
  ticket: string;
  expires_in_seconds: number;
}

export interface Attachment {
  id: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  url: string;
  created_at: string;
}

export interface Reaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface MessageReceipt {
  user_id: string;
  status: "sent" | "delivered" | "read";
  delivered_at: string | null;
  read_at: string | null;
}

export interface MessageReplyPreview {
  id: string;
  sender_id: string | null;
  sender_name: string;
  content: string | null;
  message_type: string;
  is_deleted?: boolean;
}

export type MessageStatus = "sending" | "sent" | "delivered" | "read";

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  sender_name: string;
  sender_avatar_url: string | null;
  client_msg_id: string | null;
  message_type: "text" | "attachment" | "system";
  content: string | null;
  reply_to_id: string | null;
  reply_to: MessageReplyPreview | null;
  is_deleted: boolean;
  created_at: string;
  edited_at: string | null;
  expires_at?: string | null;
  status: MessageStatus;
  receipts: MessageReceipt[];
  attachments: Attachment[];
  reactions: Reaction[];
}

export interface MessagesPage {
  items: Message[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface ConversationMember {
  user_id: string;
  role: "admin" | "member";
  is_muted: boolean;
  joined_at: string;
  user: User;
}

export interface Conversation {
  id: string;
  type: "direct" | "group";
  name: string | NoneOrString;
  description: string | null;
  avatar_url: string | null;
  disappearing_timer_seconds?: number | null;
  created_by: string | null;
  last_message_at: string | null;
  created_at: string;
  members: ConversationMember[];
  last_message: Message | null;
  unread_count: number;
}

type NoneOrString = string | null;

export type WsConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";

export interface WsServerEvent {
  type: string;
  data: Record<string, unknown>;
}
