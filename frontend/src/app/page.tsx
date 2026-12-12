"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { ChatView } from "@/components/chat/chat-view";
import { ToastStack } from "@/components/common/toast-stack";
import { ContactsPanel } from "@/components/contacts/contacts-panel";
import { AppShell, type AppSection } from "@/components/layout/app-shell";
import { AddContactModal } from "@/components/modals/add-contact-modal";
import { CreateGroupModal } from "@/components/modals/create-group-modal";
import { GroupInfoDrawer } from "@/components/modals/group-info-drawer";
import { NewChatModal } from "@/components/modals/new-chat-modal";
import { ProfileSettingsModal } from "@/components/modals/profile-settings-modal";
import { useAuth } from "@/components/providers/auth-provider";
import { ChatProvider, useChat } from "@/components/providers/chat-provider";
import { ConversationSidebar } from "@/components/sidebar/conversation-sidebar";
import type { User } from "@/types";

function SignalWorkspace({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => Promise<void>;
}) {
  const {
    conversations,
    activeConversationId,
    wsStatus,
    openDirectChat,
  } = useChat();

  const [activeSection, setActiveSection] = useState<AppSection>("chats");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);

  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveSection("chats");
        window.requestAnimationFrame(() => {
          const searchInput = document.getElementById(
            "sidebar-chat-search"
          ) as HTMLInputElement | null;
          searchInput?.focus();
          searchInput?.select();
        });
        return;
      }

      if (e.key === "Escape") {
        if (
          e.target instanceof HTMLElement &&
          (e.target.getAttribute("aria-label") === "Edit message text" ||
            e.target.id === "sidebar-chat-search")
        ) {
          return;
        }
        if (document.querySelector('[aria-label^="Preview "]')) {
          return;
        }
        if (settingsOpen) {
          setSettingsOpen(false);
        } else if (addContactOpen) {
          setAddContactOpen(false);
        } else if (newGroupOpen) {
          setNewGroupOpen(false);
        } else if (newChatOpen) {
          setNewChatOpen(false);
        } else if (infoDrawerOpen) {
          setInfoDrawerOpen(false);
        }
      }
    }

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [settingsOpen, addContactOpen, newGroupOpen, newChatOpen, infoDrawerOpen]);

  const unreadTotal = conversations.reduce(
    (sum, c) => sum + c.unread_count,
    0
  );

  const sidebar =
    activeSection === "contacts" ? (
      <ContactsPanel
        onStartChat={async (peerUserId) => {
          await openDirectChat(peerUserId);
          setActiveSection("chats");
        }}
      />
    ) : (
      <ConversationSidebar
        onNewChat={() => setNewChatOpen(true)}
        onNewGroup={() => setNewGroupOpen(true)}
      />
    );

  return (
    <>
      <AppShell
        user={user}
        sidebar={sidebar}
        activeSection={activeSection}
        unreadTotal={unreadTotal}
        wsStatus={wsStatus}
        mobileShowMain={Boolean(activeConversationId) && activeSection === "chats"}
        onSelectSection={setActiveSection}
        onOpenSettings={() => setSettingsOpen(true)}
        onLogout={onLogout}
      >
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <ChatView
              key={activeConversationId ?? "empty"}
              infoDrawerOpen={infoDrawerOpen && Boolean(activeConversationId)}
              onOpenInfoDrawer={() => setInfoDrawerOpen((o) => !o)}
              onNewChat={() => setNewChatOpen(true)}
            />
          </div>

          <GroupInfoDrawer
            key={activeConversationId ?? "none"}
            open={infoDrawerOpen && Boolean(activeConversationId)}
            onClose={() => setInfoDrawerOpen(false)}
          />
        </div>
      </AppShell>

      <ProfileSettingsModal
        key={user.id + (settingsOpen ? "-open" : "-closed")}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />

      <NewChatModal
        key={newChatOpen ? "new-chat-open" : "new-chat-closed"}
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        onSwitchToGroup={() => setNewGroupOpen(true)}
        onSwitchToAddContact={() => setAddContactOpen(true)}
      />

      <AddContactModal
        key={addContactOpen ? "add-contact-open" : "add-contact-closed"}
        open={addContactOpen}
        onClose={() => setAddContactOpen(false)}
        onAdded={async (contact) => {
          await openDirectChat(contact.contact_user_id);
          setActiveSection("chats");
        }}
      />

      <CreateGroupModal
        key={newGroupOpen ? "new-group-open" : "new-group-closed"}
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
      />

      <ToastStack />
    </>
  );
}

export default function HomePage() {
  const router = useRouter();
  const { user, isLoading, logout } = useAuth();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace("/login");
    }
  }, [isLoading, user, router]);

  if (isLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span>Restoring Signal session...</span>
        </div>
      </div>
    );
  }

  return (
    <ChatProvider key={user.id}>
      <SignalWorkspace
        user={user}
        onLogout={async () => {
          await logout();
          router.replace("/login");
        }}
      />
    </ChatProvider>
  );
}
