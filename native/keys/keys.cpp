// hz-keys: tecla de "pulsar para hablar" global para Hertzone.
//
// Escucha el teclado y los botones extra del mouse con ganchos de bajo nivel (WH_KEYBOARD_LL y
// WH_MOUSE_LL), así funciona aunque el foco esté en un juego. Nunca bloquea la tecla: siempre
// pasa el evento al siguiente gancho.
//
// Protocolo por stdin (una orden por línea):
//   watch <vk>   vigilar esa tecla virtual (0 = ninguna)
//   capture      reportar la próxima tecla o botón que se apriete
// Salida por stdout:
//   down / up    la tecla vigilada se apretó o se soltó
//   key <vk>     tecla capturada
//   cancel       se canceló la captura con Escape
// Sale solo cuando se cierra stdin.
#include <windows.h>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <thread>

static DWORD g_mainThread = 0;
static int g_vk = 0;
static bool g_down = false;
static bool g_capture = false;

constexpr UINT MSG_WATCH = WM_APP + 1;
constexpr UINT MSG_CAPTURE = WM_APP + 2;

static void emit(const char* line) {
  fputs(line, stdout);
  fflush(stdout);
}

// Todo corre en el hilo principal (el de los ganchos), así que no hace falta sincronizar.
static void onInput(int vk, bool down) {
  if (g_capture && down) {
    g_capture = false;
    if (vk == VK_ESCAPE) {
      emit("cancel\n");
    } else {
      char buf[32];
      snprintf(buf, sizeof buf, "key %d\n", vk);
      emit(buf);
    }
    return;
  }
  if (vk == 0 || vk != g_vk || down == g_down) return;
  g_down = down;
  emit(down ? "down\n" : "up\n");
}

static int normalize(int vk) {
  // Las variantes izquierda/derecha cuentan como la misma tecla.
  switch (vk) {
    case VK_LSHIFT: case VK_RSHIFT: return VK_SHIFT;
    case VK_LCONTROL: case VK_RCONTROL: return VK_CONTROL;
    case VK_LMENU: case VK_RMENU: return VK_MENU;
    default: return vk;
  }
}

static LRESULT CALLBACK keyboardHook(int code, WPARAM w, LPARAM l) {
  if (code == HC_ACTION) {
    const auto* k = reinterpret_cast<KBDLLHOOKSTRUCT*>(l);
    const bool down = w == WM_KEYDOWN || w == WM_SYSKEYDOWN;
    const bool up = w == WM_KEYUP || w == WM_SYSKEYUP;
    if (down || up) onInput(normalize(static_cast<int>(k->vkCode)), down);
  }
  return CallNextHookEx(nullptr, code, w, l);
}

static LRESULT CALLBACK mouseHook(int code, WPARAM w, LPARAM l) {
  if (code == HC_ACTION) {
    const auto* m = reinterpret_cast<MSLLHOOKSTRUCT*>(l);
    // Sólo el botón central y los laterales: el izquierdo y el derecho no sirven para hablar.
    switch (w) {
      case WM_XBUTTONDOWN:
      case WM_XBUTTONUP:
        onInput(HIWORD(m->mouseData) == XBUTTON1 ? VK_XBUTTON1 : VK_XBUTTON2, w == WM_XBUTTONDOWN);
        break;
      case WM_MBUTTONDOWN: onInput(VK_MBUTTON, true); break;
      case WM_MBUTTONUP: onInput(VK_MBUTTON, false); break;
      default: break;
    }
  }
  return CallNextHookEx(nullptr, code, w, l);
}

static void readCommands() {
  char line[128];
  while (fgets(line, sizeof line, stdin)) {
    std::string cmd(line);
    if (cmd.rfind("watch ", 0) == 0) {
      PostThreadMessageW(g_mainThread, MSG_WATCH, static_cast<WPARAM>(atoi(cmd.c_str() + 6)), 0);
    } else if (cmd.rfind("capture", 0) == 0) {
      PostThreadMessageW(g_mainThread, MSG_CAPTURE, 0, 0);
    }
  }
  PostThreadMessageW(g_mainThread, WM_QUIT, 0, 0);
}

int main() {
  g_mainThread = GetCurrentThreadId();
  // Crear la cola de mensajes antes de que el otro hilo pueda postear.
  MSG msg;
  PeekMessageW(&msg, nullptr, WM_USER, WM_USER, PM_NOREMOVE);

  HINSTANCE self = GetModuleHandleW(nullptr);
  HHOOK kb = SetWindowsHookExW(WH_KEYBOARD_LL, keyboardHook, self, 0);
  HHOOK ms = SetWindowsHookExW(WH_MOUSE_LL, mouseHook, self, 0);
  if (!kb || !ms) {
    fprintf(stderr, "hz-keys: no se pudo instalar el gancho (%lu)\n", GetLastError());
    return 2;
  }

  std::thread(readCommands).detach();

  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    if (msg.message == MSG_WATCH) {
      if (g_down) emit("up\n");
      g_down = false;
      g_vk = static_cast<int>(msg.wParam);
    } else if (msg.message == MSG_CAPTURE) {
      g_capture = true;
    }
  }

  UnhookWindowsHookEx(kb);
  UnhookWindowsHookEx(ms);
  return 0;
}
