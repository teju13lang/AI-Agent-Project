
import time
import os
import sqlite3
import uuid

from datetime import datetime, timezone

from flask import Flask, request, jsonify
from flask_cors import CORS
from google import genai
from dotenv import load_dotenv


# Load local environment variables
load_dotenv()

app = Flask(__name__)

# Allow local React and deployed Vercel frontend
allowed_origins = [
    "http://localhost:5173",
    "https://ai-agent-project-ded1.vercel.app"
]

CORS(app, resources={
    r"/api/*": {
        "origins": allowed_origins
    }
})


# Gemini connection
api_key = os.getenv("GEMINI_API_KEY")

if not api_key:
    raise ValueError(
        "GEMINI_API_KEY is missing from environment variables."
    )

client = genai.Client(api_key=api_key)


# SQLite database
DATABASE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "chat_history.db"
)


# Get current time
def get_time():
    return datetime.now(timezone.utc).isoformat()


# Database connection
def get_db():
    connection = sqlite3.connect(DATABASE)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


# Initialize database
def initialize_database():
    connection = get_db()

    try:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS chats (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT 'New Chat',
                archived INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_id TEXT NOT NULL,
                role TEXT NOT NULL,
                text TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (chat_id)
                    REFERENCES chats(id)
                    ON DELETE CASCADE
            )
        """)

        connection.commit()

    finally:
        connection.close()


initialize_database()


# Check temporary Gemini errors
def is_temporary_error(error):
    error_message = str(error).upper()

    temporary_codes = [
        "429",
        "500",
        "502",
        "503",
        "504",
        "RESOURCE_EXHAUSTED",
        "UNAVAILABLE",
        "INTERNAL"
    ]

    return any(
        code in error_message
        for code in temporary_codes
    )


# Gemini response with automatic retry
def generate_ai_response(history):

    max_attempts = 3

    for attempt in range(max_attempts):

        try:
            print(
                f"Sending request to Gemini... "
                f"Attempt {attempt + 1}/{max_attempts}"
            )

            response = client.models.generate_content(
                model="gemini-3.5-flash-lite",
                contents=history
            )

            if not response.text:
                raise Exception(
                    "Gemini returned an empty response."
                )

            print("Gemini response received successfully.")

            return response.text

        except Exception as error:

            print("Gemini error:", str(error))

            if (
                is_temporary_error(error)
                and attempt < max_attempts - 1
            ):

                wait_time = 2 ** (attempt + 1)

                print(
                    f"Gemini is temporarily busy. "
                    f"Retrying in {wait_time} seconds..."
                )

                time.sleep(wait_time)

            else:
                raise


# Home route
@app.route("/")
def home():
    return jsonify({
        "message": "AI Agent is Running!",
        "status": "Connected"
    })


# Create a new chat
@app.route("/api/chats", methods=["POST"])
def create_chat():

    connection = None

    try:
        chat_id = str(uuid.uuid4())
        current_time = get_time()

        connection = get_db()

        connection.execute("""
            INSERT INTO chats (
                id, title, archived, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?)
        """, (
            chat_id,
            "New Chat",
            0,
            current_time,
            current_time
        ))

        connection.commit()

        return jsonify({
            "id": chat_id,
            "title": "New Chat",
            "archived": False,
            "messages": [],
            "created_at": current_time,
            "updated_at": current_time
        }), 201

    except Exception as error:
        print("Create chat error:", error)

        return jsonify({
            "error": "Unable to create chat."
        }), 500

    finally:
        if connection:
            connection.close()


# Get all chats and messages
@app.route("/api/chats", methods=["GET"])
def get_chats():

    connection = None

    try:
        connection = get_db()

        saved_chats = connection.execute("""
            SELECT * FROM chats
            ORDER BY updated_at DESC
        """).fetchall()

        result = []

        for chat in saved_chats:

            saved_messages = connection.execute("""
                SELECT id, role, text, created_at
                FROM messages
                WHERE chat_id = ?
                ORDER BY id ASC
            """, (chat["id"],)).fetchall()

            result.append({
                "id": chat["id"],
                "title": chat["title"],
                "archived": bool(chat["archived"]),
                "created_at": chat["created_at"],
                "updated_at": chat["updated_at"],
                "messages": [
                    {
                        "id": message["id"],
                        "role": message["role"],
                        "text": message["text"],
                        "created_at": message["created_at"]
                    }
                    for message in saved_messages
                ]
            })

        return jsonify({
            "chats": result
        })

    except Exception as error:
        print("Get chats error:", error)

        return jsonify({
            "error": "Unable to load chats."
        }), 500

    finally:
        if connection:
            connection.close()


# Rename, archive or restore chat
@app.route("/api/chats/<chat_id>", methods=["PUT"])
def update_chat(chat_id):

    connection = None

    try:
        data = request.get_json() or {}

        connection = get_db()

        chat = connection.execute(
            "SELECT * FROM chats WHERE id = ?",
            (chat_id,)
        ).fetchone()

        if not chat:
            return jsonify({
                "error": "Chat not found."
            }), 404

        title = data.get("title", chat["title"])

        archived = data.get(
            "archived",
            bool(chat["archived"])
        )

        connection.execute("""
            UPDATE chats
            SET title = ?, archived = ?, updated_at = ?
            WHERE id = ?
        """, (
            title,
            int(bool(archived)),
            get_time(),
            chat_id
        ))

        connection.commit()

        return jsonify({
            "message": "Chat updated successfully.",
            "id": chat_id,
            "title": title,
            "archived": bool(archived)
        })

    except Exception as error:
        print("Update chat error:", error)

        return jsonify({
            "error": "Unable to update chat."
        }), 500

    finally:
        if connection:
            connection.close()


# Delete chat and its messages
@app.route("/api/chats/<chat_id>", methods=["DELETE"])
def delete_chat(chat_id):

    connection = None

    try:
        connection = get_db()

        cursor = connection.execute(
            "DELETE FROM chats WHERE id = ?",
            (chat_id,)
        )

        connection.commit()

        if cursor.rowcount == 0:
            return jsonify({
                "error": "Chat not found."
            }), 404

        return jsonify({
            "message": "Chat deleted successfully."
        })

    except Exception as error:
        print("Delete chat error:", error)

        return jsonify({
            "error": "Unable to delete chat."
        }), 500

    finally:
        if connection:
            connection.close()


# Send message and get AI response
@app.route("/api/chat", methods=["POST"])
def chat():

    connection = None

    try:
        data = request.get_json() or {}

        user_message = data.get("message", "")

        if not isinstance(user_message, str):
            return jsonify({
                "error": "Message must be text."
            }), 400

        user_message = user_message.strip()

        chat_id = (
            data.get("chat_id")
            or data.get("session_id")
        )

        if not user_message:
            return jsonify({
                "error": "Message cannot be empty."
            }), 400

        if not chat_id:
            return jsonify({
                "error": "Chat ID is required."
            }), 400

        # Open database
        connection = get_db()

        chat_record = connection.execute(
            "SELECT * FROM chats WHERE id = ?",
            (chat_id,)
        ).fetchone()

        if not chat_record:
            return jsonify({
                "error": "Chat not found. Please create a new chat."
            }), 404

        # Save user message
        current_time = get_time()

        connection.execute("""
            INSERT INTO messages (
                chat_id, role, text, created_at
            )
            VALUES (?, ?, ?, ?)
        """, (
            chat_id,
            "user",
            user_message,
            current_time
        ))

        # Automatically create chat title
        if chat_record["title"] == "New Chat":

            title = user_message[:40]

            connection.execute("""
                UPDATE chats
                SET title = ?
                WHERE id = ?
            """, (title, chat_id))

        connection.execute("""
            UPDATE chats
            SET updated_at = ?
            WHERE id = ?
        """, (current_time, chat_id))

        # Load saved conversation
        saved_messages = connection.execute("""
            SELECT role, text
            FROM messages
            WHERE chat_id = ?
            ORDER BY id ASC
        """, (chat_id,)).fetchall()

        history = []

        for message in saved_messages:

            history.append({
                "role": (
                    "model"
                    if message["role"] == "assistant"
                    else "user"
                ),
                "parts": [
                    {"text": message["text"]}
                ]
            })

        connection.commit()
        connection.close()
        connection = None

        # Generate Gemini response
        assistant_message = generate_ai_response(history)

        # Save AI response
        connection = get_db()

        connection.execute("""
            INSERT INTO messages (
                chat_id, role, text, created_at
            )
            VALUES (?, ?, ?, ?)
        """, (
            chat_id,
            "assistant",
            assistant_message,
            get_time()
        ))

        connection.execute("""
            UPDATE chats
            SET updated_at = ?
            WHERE id = ?
        """, (get_time(), chat_id))

        connection.commit()

        return jsonify({
            "response": assistant_message,
            "chat_id": chat_id
        })

    except Exception as error:

        print("Chat error:", str(error))

        if is_temporary_error(error):

            return jsonify({
                "error": (
                    "Gemini is currently busy. "
                    "Please wait a little and try again."
                ),
                "retry_available": True
            }), 503

        return jsonify({
            "error": "Unable to process your message. Please try again."
        }), 500

    finally:
        if connection:
            connection.close()


# Start Flask server
if __name__ == "__main__":

    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False
    )
