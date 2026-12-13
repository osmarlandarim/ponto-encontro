// Igual ao padrão da Expo, mais a marca que liga cada pacote de código ao seu
// mapa no Sentry (para o erro mostrar o arquivo e a linha certos).
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
