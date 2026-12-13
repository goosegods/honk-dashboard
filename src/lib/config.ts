let base = "https://honkzero.com";

export const setWebUrl = (url: string) => {
  base = url.replace(/\/$/, "");
};

export const webUrl = () => base;
