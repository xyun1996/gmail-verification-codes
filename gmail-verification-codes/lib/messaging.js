/** popup / options 共用的消息发送助手 */

export function send(type) {
  return chrome.runtime.sendMessage({ type });
}
