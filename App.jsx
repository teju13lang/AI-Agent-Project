
import { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./App.css";

const API_URL = "http://127.0.0.1:5000";

function App() {
  const [chats, setChats] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [menuId, setMenuId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [attachment, setAttachment] = useState(null);
  const [showAttachments, setShowAttachments] = useState(false);

  const fileRef = useRef(null);
  const chatEndRef = useRef(null);
  const inputRef = useRef(null);

  const activeChat = chats.find((chat) => chat.id === activeId);

  // Load saved conversations when website opens or refreshes
  useEffect(() => {
    const loadChats = async () => {
      try {
        const response = await fetch(`${API_URL}/api/chats`);
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Could not load chat history.");
        }

        const savedChats = data.chats || [];
        setChats(savedChats);

        const latestChat = savedChats.find((chat) => !chat.archived);

        if (latestChat) {
          setActiveId(latestChat.id);
        }
      } catch (error) {
        console.error("Loading chat history failed:", error);
        alert(
          "Unable to load chat history. Please check that the backend is running."
        );
      } finally {
        setHistoryLoading(false);
      }
    };

    loadChats();
  }, []);

  // Automatically scroll to the latest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chats, activeId, loading]);

  // Update chat locally
  const updateChatLocally = (id, updates) => {
    setChats((previous) =>
      previous.map((chat) =>
        chat.id === id ? { ...chat, ...updates } : chat
      )
    );
  };

  // Create new chat in database
  const newChat = async () => {
    try {
      const response = await fetch(`${API_URL}/api/chats`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      const chat = await response.json();

      if (!response.ok) {
        throw new Error(chat.error || "Could not create a new chat.");
      }

      setChats((previous) => [chat, ...previous]);
      setActiveId(chat.id);
      setShowArchived(false);
      setMenuId(null);
      setInput("");
      setAttachment(null);
      setShowAttachments(false);
    } catch (error) {
      console.error(error);
      alert(error.message || "Unable to create a new chat.");
    }
  };

  // Rename chat
  const startRename = (chat) => {
    setEditingId(chat.id);
    setRenameValue(chat.title);
    setMenuId(null);
  };

  const saveRename = async (id) => {
    const newTitle = renameValue.trim();
    setEditingId(null);

    if (!newTitle) return;

    const chat = chats.find((item) => item.id === id);

    if (!chat || chat.title === newTitle) return;

    updateChatLocally(id, { title: newTitle });

    try {
      const response = await fetch(`${API_URL}/api/chats/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newTitle }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not rename chat.");
      }
    } catch (error) {
      console.error(error);
      alert("Could not save the new chat name. Please try again.");
    }
  };

  // Delete chat
  const deleteChat = async (id) => {
    if (!window.confirm("Delete this conversation permanently?")) return;

    try {
      const response = await fetch(`${API_URL}/api/chats/${id}`, {
        method: "DELETE",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not delete chat.");
      }

      setChats((previous) =>
        previous.filter((chat) => chat.id !== id)
      );

      if (activeId === id) {
        setActiveId(null);
      }

      setMenuId(null);
    } catch (error) {
      console.error(error);
      alert("Unable to delete this conversation.");
    }
  };

  // Archive chat
  const archiveChat = async (id) => {
    updateChatLocally(id, { archived: true });

    if (activeId === id) {
      setActiveId(null);
    }

    setMenuId(null);

    try {
      const response = await fetch(`${API_URL}/api/chats/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: true }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not archive chat.");
      }
    } catch (error) {
      console.error(error);
      alert("Unable to archive this conversation.");
    }
  };

  // Restore archived chat
  const restoreChat = async (id) => {
    updateChatLocally(id, { archived: false });
    setMenuId(null);

    try {
      const response = await fetch(`${API_URL}/api/chats/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: false }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not restore chat.");
      }
    } catch (error) {
      console.error(error);
      alert("Unable to restore this conversation.");
    }
  };

  // Share conversation
  const shareChat = async (chat) => {
    const text = chat.messages
      .map((message) => `${message.role}: ${message.text}`)
      .join("\n\n");

    try {
      if (navigator.share) {
        await navigator.share({
          title: chat.title,
          text,
        });
      } else {
        await navigator.clipboard.writeText(text);
        alert("Conversation copied. You can share it now.");
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        alert("Unable to share this conversation.");
      }
    }

    setMenuId(null);
  };

  // Copy conversation
  const copyChat = async (chat) => {
    const text = chat.messages
      .map((message) => `${message.role}: ${message.text}`)
      .join("\n\n");

    try {
      await navigator.clipboard.writeText(text);
      alert("Conversation copied!");
    } catch {
      alert("Could not copy conversation.");
    }

    setMenuId(null);
  };

  // Send message to Flask and Gemini
  const sendMessage = async () => {
    if ((!input.trim() && !attachment) || loading || !activeChat) return;

    if (attachment) {
      alert(
        "File upload is not connected to Gemini yet. For now, please send a text message."
      );
      return;
    }

    const message = input.trim();
    const chatId = activeId;

    if (!message) return;

    // Display user message immediately
    updateChatLocally(chatId, {
      messages: [
        ...activeChat.messages,
        { role: "user", text: message },
      ],
      title:
        activeChat.messages.length === 0
          ? message.slice(0, 40)
          : activeChat.title,
    });

    setInput("");
    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message,
          chat_id: chatId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Server error");
      }

      setChats((previous) =>
        previous.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                title:
                  chat.title === "New Chat"
                    ? message.slice(0, 40)
                    : chat.title,
                messages: [
                  ...chat.messages,
                  {
                    role: "assistant",
                    text: data.response,
                  },
                ],
              }
            : chat
        )
      );
    } catch (error) {
      console.error(error);

      setChats((previous) =>
        previous.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                messages: [
                  ...chat.messages,
                  {
                    role: "assistant",
                    text: `Unable to get a response: ${error.message}. Please check your Flask backend.`,
                  },
                ],
              }
            : chat
        )
      );
    } finally {
      setLoading(false);
    }
  };

  // Handle file selection
  const handleFile = (event) => {
    const file = event.target.files?.[0];

    if (!file) return;

    setAttachment(file);
    event.target.value = "";
  };

  // Voice input
  const startVoice = () => {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("Voice input is not supported in this browser.");
      return;
    }

    const recognition = new SpeechRecognition();

    recognition.lang = "en-IN";

    recognition.onresult = (event) => {
      setInput(
        (previous) =>
          previous + event.results[0][0].transcript
      );
    };

    recognition.start();
  };

  const visibleChats = chats.filter(
    (chat) => Boolean(chat.archived) === showArchived
  );

  return (
    <div className="app-container">

      {/* Sidebar */}
      <aside className="sidebar">

        <div className="logo">✦ AI Agent</div>

        <button className="new-chat" onClick={newChat}>
          + New Chat
        </button>

        <button
          className="archive-toggle"
          onClick={() => {
            setShowArchived(!showArchived);
            setActiveId(null);
            setMenuId(null);
          }}
        >
          {showArchived
            ? "← Back to chats"
            : "▣ Archived Chats"}
        </button>

        <p className="sidebar-heading">
          {showArchived ? "ARCHIVED" : "RECENT CHATS"}
        </p>

        <div className="chat-list">

          {historyLoading ? (
            <p className="empty-list">
              Loading chat history...
            </p>
          ) : (
            <>
              {visibleChats.map((chat) => (

                <div
                  className={`chat-item ${
                    activeId === chat.id ? "active" : ""
                  }`}
                  key={chat.id}
                >

                  {editingId === chat.id ? (
                    <input
                      className="rename-input"
                      value={renameValue}
                      onChange={(event) =>
                        setRenameValue(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          saveRename(chat.id);
                        }

                        if (event.key === "Escape") {
                          setEditingId(null);
                        }
                      }}
                      onBlur={() => saveRename(chat.id)}
                      autoFocus
                    />
                  ) : (
                    <button
                      className="chat-title"
                      onClick={() => {
                        setActiveId(chat.id);
                        setMenuId(null);
                      }}
                    >
                      {chat.title}
                    </button>
                  )}

                  <button
                    className="dots-button"
                    onClick={() =>
                      setMenuId(
                        menuId === chat.id ? null : chat.id
                      )
                    }
                  >
                    ⋯
                  </button>

                  {menuId === chat.id && (
                    <div className="chat-menu">

                      {!showArchived && (
                        <>
                          <button
                            onClick={() => startRename(chat)}
                          >
                            ✏️ Rename
                          </button>

                          <button
                            onClick={() => shareChat(chat)}
                          >
                            ↗ Share
                          </button>

                          <button
                            onClick={() => copyChat(chat)}
                          >
                            ▢ Copy conversation
                          </button>

                          <button
                            onClick={() => archiveChat(chat.id)}
                          >
                            ▣ Archive
                          </button>
                        </>
                      )}

                      {showArchived && (
                        <button
                          onClick={() => restoreChat(chat.id)}
                        >
                          ↶ Restore
                        </button>
                      )}

                      <button
                        className="delete-option"
                        onClick={() => deleteChat(chat.id)}
                      >
                        🗑 Delete
                      </button>

                    </div>
                  )}

                </div>
              ))}

              {visibleChats.length === 0 && (
                <p className="empty-list">
                  No conversations yet.
                </p>
              )}
            </>
          )}

        </div>

        <div className="sidebar-footer">
          Your Personal AI Assistant
        </div>

      </aside>

      {/* Main content */}
      <main className="main-content">

        <header className="topbar">

          <div>
            <h2>
              {activeChat?.title || "AI Assistant"}
            </h2>

            <p>
              <span className="online-dot" /> Online
            </p>
          </div>

          <button
            className="header-new-chat"
            onClick={newChat}
          >
            + New Chat
          </button>

        </header>

        {/* Chat messages */}
        <section className="chat-area">

          {!activeChat || activeChat.messages.length === 0 ? (
            <div className="welcome">
              <div className="welcome-icon">✦</div>

              <h1>How can I help you today?</h1>

              <p>
                Ask me anything. Let's start a conversation!
              </p>
            </div>
          ) : (
            activeChat.messages.map((message, index) => (

              <div
                className={`message-row ${message.role}`}
                key={message.id || index}
              >

                <div className="message-avatar">
                  {message.role === "user" ? "You" : "AI"}
                </div>

                <div className="message-content">

                  <span className="message-name">
                    {message.role === "user"
                      ? "You"
                      : "AI Assistant"}
                  </span>

                  {/* Markdown formatted messages */}
                  <div className="message-bubble">
                    {message.role === "assistant" ? (
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {(message.text || "").replace(/\\([*_`])/g, "$1")}
                      </ReactMarkdown>
                    ) : (
                      message.text
                    )}
                  </div>

                </div>

              </div>
            ))
          )}

          {loading && (
            <div className="typing">
              AI is thinking...
            </div>
          )}

          <div ref={chatEndRef} />

        </section>

        {/* Input section */}
        <footer className="input-section">

          {attachment && (
            <div className="attachment-preview">
              📎 {attachment.name}

              <button
                onClick={() => setAttachment(null)}
              >
                ✕
              </button>
            </div>
          )}

          <div className="input-box">

            {/* Attachment menu */}
            <div className="attachment-wrapper">

              <button
                className="tool-button"
                title="Add attachments"
                aria-label="Add attachments"
                aria-expanded={showAttachments}
                onClick={() =>
                  setShowAttachments((previous) => !previous)
                }
              >
                ＋
              </button>

              {showAttachments && (
                <div className="attachment-menu">

                  <button
                    type="button"
                    onClick={() => {
                      if (!fileRef.current) return;

                      fileRef.current.accept = "image/*";
                      fileRef.current.removeAttribute("capture");
                      fileRef.current.click();

                      setShowAttachments(false);
                    }}
                  >
                    🖼️ Upload Photo
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!fileRef.current) return;

                      fileRef.current.accept =
                        ".pdf,.doc,.docx,.txt,.csv,.xlsx";

                      fileRef.current.removeAttribute("capture");
                      fileRef.current.click();

                      setShowAttachments(false);
                    }}
                  >
                    📄 Upload Document
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!fileRef.current) return;

                      fileRef.current.accept = "image/*";

                      fileRef.current.setAttribute(
                        "capture",
                        "environment"
                      );

                      fileRef.current.click();

                      setShowAttachments(false);
                    }}
                  >
                    📷 Take Photo
                  </button>

                </div>
              )}

            </div>

            {/* Hidden file input */}
            <input
              type="file"
              ref={fileRef}
              hidden
              accept="image/*,.pdf,.doc,.docx,.txt,.csv,.xlsx"
              onChange={handleFile}
            />

            {/* Message box */}
            <textarea
              ref={inputRef}
              placeholder="Message your AI Agent..."
              value={input}
              onChange={(event) =>
                setInput(event.target.value)
              }
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey
                ) {
                  event.preventDefault();
                  sendMessage();
                }
              }}
              rows="1"
            />

            {/* Voice input */}
            <button
              className="tool-button"
              title="Voice input"
              onClick={startVoice}
            >
              🎙
            </button>

            {/* Send message */}
            <button
              className="send-button"
              onClick={sendMessage}
              disabled={!input.trim() || loading || !activeChat}
            >
              ➤
            </button>

          </div>

          <p className="footer-note">
            AI can make mistakes. Check important information.
          </p>

        </footer>

      </main>
    </div>
  );
}

export default App;
