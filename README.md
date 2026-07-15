# 🚀 LeetCode AI Auto-Solver

An AI-powered Chrome Extension that automatically fetches the current LeetCode problem, generates an optimized solution using an LLM (Groq API), and fills the solution directly into the LeetCode editor.

> ⚠️ This extension is intended for educational purposes, learning, and productivity assistance. Users should review the generated solution before submitting.

---

# ✨ Features

- 📖 Automatically extracts the current LeetCode problem.
- 🤖 Generates optimized solutions using Groq LLM.
- 💻 Automatically fills the generated solution into the LeetCode Monaco editor.
- ⚙️ Configurable AI model.
- 🔑 Secure local API key storage using Chrome Storage.
- 🚀 Manual solve mode.
- 📌 Optional auto-submit support.
- 📝 Preserves LeetCode function signature.
- ⚡ Fast inference powered by Groq.

---

# 🛠 Tech Stack

- JavaScript (ES6)
- Chrome Extension Manifest V3
- Groq API
- HTML
- CSS
- Chrome Storage API
- Monaco Editor Integration

---

# 📂 Project Structure

```
LeetCode-AI-Auto-Solver/
│
├── background.js          # Handles API communication and business logic
├── content.js             # Extracts problem details from LeetCode
├── inject.js              # Injects generated code into Monaco editor
├── popup.html             # Extension UI
├── popup.js               # Popup functionality
├── options.html           # Extension options page
├── manifest.json          # Chrome Extension Manifest
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

---

# ⚙️ Installation

## 1. Clone the repository

```bash
git clone https://github.com/yourusername/LeetCode-AI-Auto-Solver.git
```

or download the ZIP and extract it.

---

## 2. Open Chrome Extensions

Go to

```
chrome://extensions/
```

Enable

```
Developer Mode
```

Click

```
Load Unpacked
```

Select the project folder.

---

# 🔑 Getting a Groq API Key

1. Visit

https://console.groq.com/keys

2. Login or create an account.

3. Create a new API key.

4. Copy the generated key.

Example:

```
gsk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

---

# 🚀 Usage

1. Open any LeetCode problem.

2. Click the extension icon.

3. Select

```
Provider:
Groq
```

4. Enter your model.

Recommended:

```
llama-3.3-70b-versatile
```

or

```
llama-3.1-8b-instant
```

5. Paste your Groq API Key.

6. Click

```
Save Settings
```

7. Click

```
Solve Current Problem Now
```

The generated solution will automatically populate the LeetCode editor.

---

# 🧠 Supported Models

Examples include:

- llama-3.3-70b-versatile
- llama-3.1-8b-instant
- openai/gpt-oss-20b *(if available on your Groq account)*

---

# 📸 Screenshots

## Extension Popup

*(Add a screenshot here)*

---

## Generated Solution

*(Add a screenshot here)*

---

## Working Demo

*(Optional GIF demonstrating the extension)*

---

# 🔄 Workflow

```
LeetCode Problem
        │
        ▼
Content Script
        │
        ▼
Background Service Worker
        │
        ▼
Groq API
        │
        ▼
Generated Solution
        │
        ▼
Inject.js
        │
        ▼
Monaco Editor
```

---

# 🔒 Security

- API keys are stored locally using Chrome Storage.
- Keys are never hardcoded.
- No user credentials are collected.
- Communication occurs directly between the extension and Groq API.

---

# ⚠️ Limitations

- Requires a valid Groq API key.
- AI-generated solutions may occasionally require manual review.
- Performance depends on the selected LLM model.
- Free-tier API limits may apply.

---

# 🚀 Future Improvements

- Multi-provider support (OpenAI, Anthropic, Gemini).
- Automatic language detection.
- One-click explanation of generated code.
- Solution optimization mode.
- Code complexity analysis.
- Local caching of previous solutions.
- Retry mechanism for API rate limits.
- Dark mode improvements.

---

# 👩‍💻 Author

**Aditi Gemini**

B.Tech Computer Science Engineering

---

# ⭐ If you found this project useful

Please consider giving it a ⭐ on GitHub!

---

# 📜 License

This project is licensed under the MIT License.

```
MIT License

Copyright (c) 2026 Aditi Gemini

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files...
```
