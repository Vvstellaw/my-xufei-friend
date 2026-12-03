import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'frontend', plugins: [react()],
  build: {outDir:'dist', sourcemap:false, target:'es2022'},
  server: {host:'127.0.0.1',port:5173,strictPort:true,
    proxy:{'/api':{target:'http://127.0.0.1:4177',changeOrigin:true,configure:proxy=>{proxy.on('proxyReq',request=>request.setHeader('Origin','http://127.0.0.1:4177'));}},'/materials':{target:'http://127.0.0.1:4177',changeOrigin:true},'/privacy':{target:'http://127.0.0.1:4177',changeOrigin:true}}},
});
