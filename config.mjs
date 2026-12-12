export function check(url,key){
 if(!url||!key)return 'Заполните VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY в .env'
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url))return 'Укажите Project URL вида https://ваш-проект.supabase.co'
 if(!/^sb_publishable_[\w-]{15,}$/.test(key))return 'Укажите публичный ключ sb_publishable_… из Supabase → API Keys'
 return ''
}
