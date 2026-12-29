import { useEffect, useRef, useState } from "react";
import { Modal, View, useColorScheme } from "react-native";
import { attachHost, replaceBaseContext, seedBaseContext } from "./controller";
import { CHAT_BACKGROUND, OsonaiChat, type OsonaiChatProps } from "./OsonaiChat";

export type OsonaiHostProps = OsonaiChatProps;

export function OsonaiHost(props: OsonaiHostProps) {
  const [visible, setVisible] = useState(false);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    return attachHost({
      open: () => {
        if (latest.current.onOpenChat) latest.current.onOpenChat();
        else setVisible(true);
      },
      close: () => setVisible(false),
    });
  }, []);

  const contextKey = JSON.stringify(props.context ?? {});
  const prevContextKey = useRef<string | null>(null);
  useEffect(() => {
    const parsed = JSON.parse(contextKey) as Record<string, unknown>;
    if (prevContextKey.current === null) {
      prevContextKey.current = contextKey;
      seedBaseContext(parsed);
      return;
    }
    if (prevContextKey.current !== contextKey) {
      prevContextKey.current = contextKey;
      replaceBaseContext(parsed);
    }
  }, [contextKey]);

  const system = useColorScheme();
  if (props.onOpenChat || !visible) return null;

  const mode = props.theme?.mode;
  const backgroundColor = CHAT_BACKGROUND[mode === "dark" || (mode !== "light" && system === "dark") ? "dark" : "light"];
  const closeModal = () => {
    setVisible(false);
    props.onClose?.();
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={closeModal}>
      <View style={{ flex: 1, backgroundColor }}>
        <OsonaiChat
          {...props}
          showClose={props.showClose ?? true}
          onClose={closeModal}
          onOpen={(kind, id) => {
            setVisible(false);
            props.onOpen?.(kind, id);
          }}
        />
      </View>
    </Modal>
  );
}
