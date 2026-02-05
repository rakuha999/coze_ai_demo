const ipt = document.getElementById('ipt');
const bot_id = document.getElementById('bot_id');
const token = document.getElementById('token');
const btn = document.getElementById('btn');
const reply = document.getElementById('reply');
const endpoint = 'https://api.coze.cn/v3/chat';

// btn 保存bot_id和token到localStorage中
btn.addEventListener('click', function() {
  if (!bot_id.value || !token.value) {
    alert('请填写Bot ID和Token');
    return;
  }
  localStorage.setItem('bot_id', bot_id.value);
  localStorage.setItem('token', token.value);
});

// 引入marked.js用于Markdown转HTML
// 请确保在HTML中引入marked.js，例如:
// <script src="https://cdn.jsdelivr.net/npm/marked/marked.min.js"></script>

// 配置marked选项
if (typeof marked !== 'undefined') {
  marked.setOptions({
    breaks: true, // 自动将换行符转换为<br>
    gfm: true,    // 使用GitHub风格的Markdown
    highlight: function(code, lang) {
      // 如果有highlight.js，可以使用它来高亮代码
      if (typeof hljs !== 'undefined') {
        const language = hljs.getLanguage(lang) ? lang : 'plaintext';
        return hljs.highlight(code, { language }).value;
      }
      return code;
    }
  });
}

// 存储当前对话状态
let currentMessage = {
  rawText: '',      // 原始Markdown文本
  html: '',         // 转换后的HTML
  isComplete: false // 消息是否完整
};

let currentBubbleElement = null; // 当前正在更新的气泡元素
let isTyping = false;            // 是否正在打字
let messageQueue = [];           // 消息队列
let bufferedContent = '';        // 缓冲未处理完的内容

async function send(event, token, bot_id) {
  const prompt = event.target.value;
  
  // 清空输入框
  event.target.value = '';
  
  // 首先显示用户消息
  displayUserMessage(prompt);
  
  // 重置当前消息状态
  resetCurrentMessage();
  
  const payload = {
    conversation_id: '',
    bot_id,
    user_id: '696438347282704', // 随意
    additional_messages: [
      {
        role: 'user',
        content: prompt,
        content_type: 'text',
      },
    ],
    stream: true,
  };
  
  try {
    const response = await fetch(`${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',

        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }
    
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        currentMessage.isComplete = true;
        break;
      }
      
      const chunk = decoder.decode(value);
      processMessageContent(chunk);
    }
    
  } catch (error) {
    console.error('请求失败:', error);
    displayErrorMessage(`请求失败: ${error.message}`);
  }
}

// 重置当前消息状态
function resetCurrentMessage() {
  currentMessage = {
    rawText: '',
    html: '',
    isComplete: false
  };
  currentBubbleElement = null;
}

// 显示用户消息
function displayUserMessage(message) {
  const chatWindow = document.getElementById('chatWindow');
  
  // 创建用户消息容器
  const messageContainer = document.createElement('div');
  messageContainer.className = 'chat-message right';
  
  // 创建气泡
  const bubble = document.createElement('div');
  bubble.className = 'bubble bubble-right';
  
  // 处理用户消息中的Markdown（如果有的话）
  const html = convertMarkdownToHTML(message);
  bubble.innerHTML = html;
  
  messageContainer.appendChild(bubble);
  chatWindow.appendChild(messageContainer);
  
  // 滚动到底部
  scrollToBottom();
}

// 显示错误消息
function displayErrorMessage(message) {
  const chatWindow = document.getElementById('chatWindow');
  
  const messageContainer = document.createElement('div');
  messageContainer.className = 'chat-message error';
  
  const bubble = document.createElement('div');
  bubble.className = 'bubble bubble-error';
  bubble.textContent = message;
  
  messageContainer.appendChild(bubble);
  chatWindow.appendChild(messageContainer);
  
  scrollToBottom();
}

// 处理流式响应内容
function processMessageContent(content) {
  // 将新内容追加到缓冲区
  bufferedContent += content;
  
  // 查找所有完整的 SSE 消息
  let start = 0;
  let position;
  
  while ((position = bufferedContent.indexOf('\n\n', start)) !== -1) {
    // 提取一个完整的消息
    const messageBlock = bufferedContent.substring(start, position);
    
    // 解析 SSE 消息
    const parsedMessage = parseSSEMessage(messageBlock);
    
    if (parsedMessage && parsedMessage.event === 'conversation.message.delta') {
      try {
        // 解析数据部分的 JSON
        const dataObject = JSON.parse(parsedMessage.data);
        
        // 检查是否有内容需要显示
        if (dataObject.content || dataObject.reasoning_content) {
          const newContent = dataObject.content || dataObject.reasoning_content;
          
          // 更新当前消息的原始文本
          currentMessage.rawText += newContent;
          
          // 将新的Markdown转换为HTML
          const incrementalHTML = convertMarkdownToHTML(newContent);
          
          // 将转换后的HTML加入消息队列
          messageQueue.push({
            raw: newContent,
            html: incrementalHTML
          });
          
          // 处理队列
          processQueue();
        }
      } catch (error) {
        console.error('Error parsing JSON:', error);
        console.log('Problematic data:', parsedMessage.data);
      }
    }
    
    // 移动到下一个消息
    start = position + 2; // 跳过 '\n\n'
  }
  
  // 保留未完成的消息部分
  bufferedContent = bufferedContent.substring(start);
}

// 处理消息队列
function processQueue() {
  if (!isTyping && messageQueue.length > 0) {
    isTyping = true;
    
    // 从队列中取出下一条消息
    const message = messageQueue.shift();
    
    // 开始显示消息
    typeMessage(message);
  }
}

// 解析SSE消息
function parseSSEMessage(messageBlock) {
  const lines = messageBlock.split('\n');
  const result = {};
  
  for (const line of lines) {
    if (line.startsWith('event:')) {
      result.event = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      result.data = line.slice(5).trim();
    }
  }
  
  return result.event && result.data ? result : null;
}

// 打字机效果显示消息
function typeMessage(messageData) {
  // 如果当前没有气泡元素，创建新气泡
  if (!currentBubbleElement) {
    // 创建消息容器
    const messageContainer = document.createElement('div');
    messageContainer.className = 'chat-message left';
    
    // 创建气泡
    const bubble = document.createElement('div');
    bubble.className = 'bubble bubble-left markdown-content';
    bubble.innerHTML = ''; // 初始化为空
    
    // 添加加载动画
    const loadingDots = document.createElement('div');
    loadingDots.className = 'loading-dots';
    loadingDots.innerHTML = '<span></span><span></span><span></span>';
    bubble.appendChild(loadingDots);
    
    currentBubbleElement = bubble;
    messageContainer.appendChild(bubble);
    
    // 将新消息添加到聊天窗口
    const chatWindow = document.getElementById('chatWindow');
    chatWindow.appendChild(messageContainer);
    
    // 滚动到底部
    scrollToBottom();
  }
  
  // 移除加载动画（如果有的话）
  const loadingDots = currentBubbleElement.querySelector('.loading-dots');
  if (loadingDots) {
    loadingDots.remove();
  }
  
  // 使用闭包保存当前状态
  let charIndex = 0;
  const htmlContent = messageData.html;
  
  // 逐字符显示HTML
  (function typeNextChar() {
    if (charIndex < htmlContent.length) {
      // 追加一个字符
      currentMessage.html += htmlContent.charAt(charIndex);
      
      // 重新渲染整个Markdown内容，确保格式正确
      renderCurrentMessage();
      
      charIndex++;
      
      // 控制打字速度
      setTimeout(typeNextChar, getTypingSpeed(htmlContent.charAt(charIndex)));
    } else {
      // 当前消息块打字完成
      isTyping = false;
      
      // 处理队列中的下一条消息
      processQueue();
      
      // 如果消息已完整接收，添加完成标记
      if (currentMessage.isComplete) {
        markMessageComplete();
      }
    }
  })();
}

// 根据字符类型设置打字速度
function getTypingSpeed(char) {
  // 标点符号稍作停顿
  if (/[.,;:!?]/.test(char)) {
    return 100; // 标点后停顿稍长
  }
  if (/\s/.test(char)) {
    return 30; // 空格稍快
  }
  return 20; // 正常字符速度
}

// 渲染当前消息
function renderCurrentMessage() {
  if (!currentBubbleElement) return;
  
  // 将当前完整的Markdown转换为HTML
  const fullHTML = convertMarkdownToHTML(currentMessage.rawText);
  
  // 设置气泡内容
  currentBubbleElement.innerHTML = fullHTML;
  
  // 如果有代码块，尝试高亮
  highlightCodeBlocks(currentBubbleElement);
  
  // 滚动到底部
  scrollToBottom();
}

// Markdown转HTML
function convertMarkdownToHTML(markdown) {
  if (!markdown || markdown.trim() === '') return '';
  
  // 如果有marked库，使用它
  if (typeof marked !== 'undefined') {
    try {
      return marked.parse(markdown);
    } catch (error) {
      console.error('Markdown转换错误:', error);
      // 降级方案：简单转义HTML并保留换行
      return escapeHTML(markdown).replace(/\n/g, '<br>');
    }
  }
  
  // 如果没有marked库，使用简单转换
  return simpleMarkdownToHTML(markdown);
}

// 简单Markdown转HTML（降级方案）
function simpleMarkdownToHTML(markdown) {
  let html = escapeHTML(markdown);
  
  // 转换标题
  html = html.replace(/^### (.*$)/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.*$)/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.*$)/gm, '<h1>$1</h1>');
  
  // 转换粗体
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__(.*?)__/g, '<strong>$1</strong>');
  
  // 转换斜体
  html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');
  html = html.replace(/_(.*?)_/g, '<em>$1</em>');
  
  // 转换代码块
  html = html.replace(/```(\w+)?\n([\s\S]*?)```/g, function(match, lang, code) {
    return `<pre><code class="language-${lang || 'text'}">${escapeHTML(code)}</code></pre>`;
  });
  
  // 转换行内代码
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  
  // 转换无序列表
  html = html.replace(/^- (.*$)/gm, '<li>$1</li>');
  html = html.replace(/<li>.*<\/li>/g, function(match) {
    if (!match.includes('</ul>')) {
      return '<ul>' + match + '</ul>';
    }
    return match;
  });
  
  // 转换链接
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>');
  
  // 转换换行
  html = html.replace(/\n/g, '<br>');
  
  return html;
}

// HTML转义
function escapeHTML(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// 高亮代码块
function highlightCodeBlocks(container) {
  if (typeof hljs !== 'undefined') {
    container.querySelectorAll('pre code').forEach((block) => {
      hljs.highlightElement(block);
    });
  }
}

// 标记消息完成
function markMessageComplete() {
  if (currentBubbleElement) {
    currentBubbleElement.classList.add('complete');
  }
}

// 滚动到底部
function scrollToBottom() {
  const chatWindow = document.getElementById('chatWindow');
  if (chatWindow) {
    chatWindow.scrollTop = chatWindow.scrollHeight;
  }
}

// 添加事件监听
ipt.addEventListener('keypress', function(event) {
  // 取出localStorage内的bot_id和token
  const bot_id = localStorage.getItem('bot_id');
  const token = localStorage.getItem('token');
  if (event.key === 'Enter' && ipt.value.trim() && bot_id && token) {
    send(event, token, bot_id);
  }
});

// 添加CSS样式
addStyles();

// 添加必要的CSS样式
function addStyles() {
  const style = document.createElement('style');
  style.textContent = `
    .chat-message {
      margin: 10px 0;
      display: flex;
    }
    
    .chat-message.left {
      justify-content: flex-start;
    }
    
    .chat-message.right {
      justify-content: flex-end;
    }
    
    .chat-message.error {
      justify-content: center;
    }
    
    .bubble {
      max-width: 70%;
      padding: 12px 16px;
      border-radius: 18px;
      word-wrap: break-word;
      line-height: 1.4;
    }
    
    .bubble-left {
      background-color: #f0f0f0;
      border-bottom-left-radius: 4px;
    }
    
    .bubble-right {
      background-color: #007aff;
      color: white;
      border-bottom-right-radius: 4px;
    }
    
    .bubble-error {
      background-color: #ff3b30;
      color: white;
      max-width: 90%;
    }
    
    .markdown-content h1,
    .markdown-content h2,
    .markdown-content h3 {
      margin-top: 1em;
      margin-bottom: 0.5em;
    }
    
    .markdown-content p {
      margin-bottom: 1em;
    }
    
    .markdown-content code {
      background-color: rgba(0,0,0,0.1);
      padding: 2px 4px;
      border-radius: 3px;
      font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
      font-size: 0.9em;
    }
    
    .markdown-content pre {
      background-color: #f6f8fa;
      border-radius: 6px;
      padding: 12px;
      overflow-x: auto;
      margin: 1em 0;
    }
    
    .markdown-content pre code {
      background-color: transparent;
      padding: 0;
    }
    
    .markdown-content ul,
    .markdown-content ol {
      padding-left: 2em;
      margin-bottom: 1em;
    }
    
    .markdown-content blockquote {
      border-left: 4px solid #ddd;
      padding-left: 1em;
      margin-left: 0;
      color: #666;
    }
    
    .markdown-content a {
      color: #007aff;
      text-decoration: none;
    }
    
    .markdown-content a:hover {
      text-decoration: underline;
    }
    
    .loading-dots {
      display: flex;
      gap: 4px;
    }
    
    .loading-dots span {
      width: 8px;
      height: 8px;
      background-color: #999;
      border-radius: 50%;
      animation: bounce 1.4s infinite ease-in-out both;
    }
    
    .loading-dots span:nth-child(1) {
      animation-delay: -0.32s;
    }
    
    .loading-dots span:nth-child(2) {
      animation-delay: -0.16s;
    }
    
    @keyframes bounce {
      0%, 80%, 100% {
        transform: scale(0);
      }
      40% {
        transform: scale(1);
      }
    }
  `;
  
  document.head.appendChild(style);
}