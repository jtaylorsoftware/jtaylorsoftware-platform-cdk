export type AppEnvironment = 'dev' | 'prod';

export interface AppConfig {
  stage: AppEnvironment;
  desiredCount: number;
  imageTag: string;
  allowedOrigin: string;
  secretName: string;
}

export const APP_CONFIGS: Record<AppEnvironment, AppConfig> = {
  dev: {
    stage: 'dev',
    desiredCount: 1,
    imageTag: 'latest',
    allowedOrigin: 'http://localhost:3000',
    secretName: 'QuizappApiSecretsDev',
  },
  prod: {
    stage: 'prod',
    desiredCount: 2,
    imageTag: '2.3.0',
    allowedOrigin: 'https://quiznow.jtaylorsoftware.com',
    secretName: 'QuizappApiSecrets',
  },
};