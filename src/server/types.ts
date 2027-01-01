export type Profile = {
  id: string;
  nickname: string;
  status_message: string | null;
  home_slug: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Letter = {
  id: string;
  receiver_id: string | null;
  sender_id: string;
  sender_nickname: string;
  receiver_nickname: string | null;
  content: string;
  is_anonymous: boolean;
  delivery_type: "direct" | "link";
  read_at: string | null;
  is_hidden: boolean;
  is_onboarding: boolean;
  created_at: string;
};

export type LetterLink = {
  id: string;
  letter_id: string;
  token: string;
  claimed_at: string | null;
  created_at: string;
};

export type LetterReaction = {
  letter_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
  updated_at: string;
};
