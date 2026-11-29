export type AppEnvironment = "dev" | "prod";

export interface AppConfig {
  stage: AppEnvironment;
  imageTag: string;
  allowedOrigin: string;
  secretName: string;
}

export const APP_CONFIGS: Record<AppEnvironment, AppConfig> = {
  dev: {
    stage: "dev",
    imageTag: "3.1.0",
    allowedOrigin: "*",
    secretName: "QuizappApiSecretsDev",
  },
  prod: {
    stage: "prod",
    imageTag: "3.1.0",
    allowedOrigin: "https://quiznow.jtaylorsoftware.com",
    secretName: "QuizappApiSecrets",
  },
};
