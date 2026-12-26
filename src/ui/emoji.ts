/** The emoji of the chat's own picker, by what people look for. Each one is a character of the phone's own font. */
export const EMOJI: [icon: string, name: string, list: string][] = [
  ['😀', 'Faces', '😀 😃 😄 😁 😆 😅 😂 🤣 🥲 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🤭 🤫 🤥 😶 😐 😑 😬 🙄 😯 😦 😧 😮 😲 🥱 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕 🤑 🤠 😈 👿 🤡 💩 👻 💀 👽 🤖'],
  ['👍', 'Hands and people', '👋 🤚 ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 💪 🦾 🧠 👀 👁️ 👅 👄 💋 🙋 🙆 🙅 🤷 🤦 🙇 💁 🧑‍🎓 🧑‍🏫 🧑‍💻 🧑‍🔬 🧑‍🚀 🧑‍✈️ 👮 🕵️ 🦸 🧘 🏃 🚶 💃 🕺'],
  ['❤️', 'Hearts and signs', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 💢 💥 💫 💦 💨 🔥 ✨ ⭐ 🌟 ⚡ 🎯 ✅ ☑️ ✔️ ❌ ❗ ❓ ‼️ ⁉️ ⚠️ 🚫 🔔 🔕 💤 ➕ ➖ ➗ ✖️ ♾️ 🟢 🟡 🔴 🔵'],
  ['📚', 'Study and things', '📚 📖 📝 ✏️ 🖊️ 📐 📏 🧮 📊 📈 📉 🗓️ 📅 📌 📎 📄 📑 📂 💡 🔬 🔭 🧪 🧬 💻 📱 ⌚ ⏰ ⏳ ⌛ ⏱️ 🎓 🏫 🏆 🥇 🥈 🥉 🎖️ 🎁 🎉 🎊 🎈 🎂 🎧 🎵 🎶 🎮 🏏 ⚽ 🏀 🏸 🎬 📷 💰 💸 🔑 🔒 🛏️ 🚿'],
  ['🌿', 'Nature and food', '🌞 🌝 🌚 🌙 🌈 ☁️ 🌧️ ⛈️ ❄️ 🌊 🌍 🌱 🌿 🍀 🌸 🌹 🌻 🌺 🍁 🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐯 🦁 🐮 🐵 🐥 🦄 🐢 🦋 🐝 🍎 🍌 🍉 🍇 🍓 🥭 🍍 🍅 🌶️ 🍕 🍔 🍟 🌮 🍜 🍛 🍚 🥟 🍿 🍩 🍪 🍫 🍰 🍦 ☕ 🍵 🥤 🧃'],
  ['🚗', 'Places', '🚗 🚕 🚌 🚑 🚒 🚓 🚜 🏍️ 🛵 🚲 🛺 🚂 🚆 🚇 ✈️ 🚀 🛸 🚁 ⛵ 🚢 🏠 🏡 🏢 🏥 🏦 🏪 🕌 🛕 ⛪ 🗼 🗽 ⛰️ 🏔️ 🏖️ 🏝️ 🎡 🎢 🇮🇳 🏁 🚩'],
];
const one = '\\p{Regional_Indicator}{2}|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})*(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})*)*';
const only = new RegExp(`^(?:${one}){1,3}$`, 'u');
/** One to three emoji on their own are shown large. */
export const isBig = (text: string): boolean => only.test(text.replace(/\s/g, ''));
