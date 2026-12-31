/** Ready-made lines, so a multilingual portrait can start at once and work without a connection. */
const BOOK: Record<string, string[]> = {
  "te": ["ప్రతి ముఖం వెయ్యి కథలను కలిగి ఉంటుంది","మీరు నా ఇల్లు మరియు నా వెలుగు","ప్రతిదానికీ ధన్యవాదాలు, అమ్మ","కుటుంబం ప్రేమ మొదలయ్యే చోటు","భయం లేకుండా మీ కలలను అనుసరించండి"],
  "gu": ["દરેક ચહેરામાં એક હજાર વાર્તાઓ હોય છે","તમે મારું ઘર અને મારો પ્રકાશ છો","દરેક વસ્તુ માટે આભાર, માતા","કુટુંબ એ છે જ્યાં પ્રેમ શરૂ થાય છે","ભય વગર તમારા સપનાને અનુસરો"],
  "kn": ["ಪ್ರತಿಯೊಂದು ಮುಖವೂ ಸಾವಿರ ಕಥೆಗಳನ್ನು ಹೊಂದಿದೆ","ನೀವು ನನ್ನ ಮನೆ ಮತ್ತು ನನ್ನ ಬೆಳಕು","ಎಲ್ಲದಕ್ಕೂ ಧನ್ಯವಾದಗಳು, ತಾಯಿ","ಕುಟುಂಬವೇ ಪ್ರೀತಿ ಆರಂಭವಾಗುವ ಸ್ಥಳ","ಭಯವಿಲ್ಲದೆ ನಿಮ್ಮ ಕನಸುಗಳನ್ನು ಅನುಸರಿಸಿ"],
  "ta": ["ஒவ்வொரு முகமும் ஆயிரம் கதைகளைச் சுமக்கிறது","நீ என் வீடும் என் வெளிச்சமும்","எல்லாவற்றிற்கும் நன்றி அம்மா","காதல் தொடங்கும் இடம் குடும்பம்","அச்சமின்றி உங்கள் கனவுகளைப் பின்பற்றுங்கள்"],
  "mr": ["प्रत्येक चेहऱ्यावर एक हजार कथा असतात","तू माझे घर आणि माझा प्रकाश आहेस","आई, प्रत्येक गोष्टीसाठी धन्यवाद","कुटुंब म्हणजे जिथे प्रेमाची सुरुवात होते","भीती न बाळगता तुमच्या स्वप्नांचे अनुसरण करा"],
  "ml": ["ഓരോ മുഖത്തിനും ആയിരം കഥകളുണ്ട്","നീ എന്റെ വീടാണ്, എന്റെ വെളിച്ചമാണ്","എല്ലാത്തിനും നന്ദി, അമ്മേ","പ്രണയം തുടങ്ങുന്നിടത്താണ് കുടുംബം","ഭയമില്ലാതെ നിങ്ങളുടെ സ്വപ്നങ്ങൾ പിന്തുടരുക"],
  "ur": ["ہر چہرے پر ایک ہزار کہانیاں ہوتی ہیں","تم میرا گھر اور میری روشنی ہو","ہر چیز کے لیے شکریہ، ماں","خاندان وہ جگہ ہے جہاں سے محبت کا آغاز ہوتا ہے","بغیر کسی خوف کے اپنے خوابوں کی پیروی کریں"],
  "de": ["Jedes Gesicht trägt tausend Geschichten","Du bist mein Zuhause und mein Licht","Danke für alles, Mutter","Die Familie ist der Ort, an dem die Liebe beginnt","Folge deinen Träumen ohne Angst"],
  "tr": ["Her yüz binlerce hikaye taşır","Sen benim evim ve ışığımsın","Her şey için teşekkür ederim anne","Aile, sevginin başladığı yerdir","Hayallerini korkusuzca takip et"],
  "pt": ["Cada rosto carrega mil histórias","Você é minha casa e minha luz","Obrigado por tudo, mãe","A família é onde o amor começa","Siga seus sonhos sem medo"],
  "it": ["Ogni volto porta mille storie","Tu sei la mia casa e la mia luce","Grazie di tutto, mamma","La famiglia è dove l’amore comincia","Segui i tuoi sogni senza paura"],
  "el": ["Κάθε πρόσωπο φέρει χίλιες ιστορίες","Είσαι το σπίτι μου και το φως μου","Ευχαριστώ για τα πάντα, μητέρα","Η οικογένεια είναι εκεί που αρχίζει η αγάπη","Ακολουθήστε τα όνειρά σας χωρίς φόβο"],
  "he": ["כל פנים נושאות אלף סיפורים","אתה הבית שלי והאור שלי","תודה על הכול, אמא","משפחה היא המקום שבו האהבה מתחילה","עקוב אחר החלומות שלך ללא פחד"],
  "fa": ["هر چهره ای هزار داستان را به همراه دارد","تو خانه و نور من هستی","بابت همه چیز ممنونم، مادر","خانواده جایی است که عشق از آن آغاز می شود","رویاهای خود را بدون ترس دنبال کنید"],
  "th": ["ใบหน้าทุกหน้ามีเรื่องราวนับพัน","คุณคือบ้านและแสงสว่างของฉัน","ขอบคุณสําหรับทุกอย่างนะ แม่","ครอบครัวคือที่ที่ความรักเริ่มต้นขึ้น","ทําตามความฝันของคุณโดยไม่ต้องกลัว"],
  "id": ["Setiap wajah membawa seribu cerita","Kau adalah rumahku dan cahayaku","Terima kasih untuk semuanya, ibu","Keluarga adalah tempat cinta dimulai","Ikuti mimpimu tanpa rasa takut"],
  "pl": ["Każda twarz niesie tysiąc historii","Jesteś moim domem i moim światłem","Dziękuję za wszystko, matko","Rodzina to miejsce, gdzie zaczyna się miłość","Podążaj za marzeniami bez strachu"],
  "uk": ["Кожне обличчя несе в собі тисячу історій","Ти мій дім і моє світло","Дякую за все, мамо","Сім'я – це місце, де починається любов","Слідуй за своїми мріями без страху"],
  "vi": ["Mỗi khuôn mặt đều mang hàng ngàn câu chuyện","Bạn là mái nhà và ánh sáng của tôi","Cảm ơn mẹ vì tất cả","Gia đình là nơi tình yêu bắt đầu","Theo đuổi ước mơ của bạn mà không sợ hãi"],
  "sv": ["Varje ansikte bär tusen historier","Du är mitt hem och mitt ljus","Tack för allt, mamma","Familjen är där kärleken börjar","Följ dina drömmar utan rädsla"],
  "nl": ["Elk gezicht draagt duizend verhalen","Jij bent mijn thuis en mijn licht","Bedankt voor alles, moeder","Familie is waar de liefde begint","Volg je dromen zonder angst"],
  "zh-Hant": ["每張臉孔都承載著千個故事","你是我的家,也是我的光","謝謝你所做的一切,媽媽","家是愛開始的地方","無懼地追隨你的夢想"],
  "en": ["Every face carries a thousand stories","You are my home and my light","Thank you for everything, mother","Family is where love begins","Follow your dreams without fear"],
  "hi": ["हर चेहरे में हज़ार कहानियाँ होती हैं","तुम मेरा घर और मेरी रोशनी हो","हर चीज़ के लिए धन्यवाद, माँ","परिवार वहीं है जहाँ प्यार शुरू होता है","बिना डरे अपने सपनों का पीछा करो"],
  "bn": ["প্রতিটি মুখ হাজার গল্প বহন করে","তুমি আমার ঘর আর আমার আলো","সবকিছুর জন্য ধন্যবাদ, মা","পরিবার সেখানেই যেখানে ভালোবাসা শুরু হয়","নির্ভয়ে তোমার স্বপ্নকে অনুসরণ করো"],
  "ar": ["كل وجه يحمل ألف قصة","أنت بيتي ونوري","شكرا لك على كل شيء يا أمي","العائلة هي حيث يبدأ الحب","اتبع أحلامك بلا خوف"],
  "ja": ["どの顔にも千の物語がある","あなたは私の家であり、私の光です","お母さん、すべてにありがとう","家族は愛が始まる場所","恐れずに夢を追いかけて"],
  "zh-Hans": ["每张面孔都承载着一千个故事","你是我的家，也是我的光","妈妈，谢谢你所做的一切","家是爱开始的地方","无所畏惧地追随你的梦想"],
  "es": ["Cada rostro guarda mil historias","Eres mi hogar y mi luz","Gracias por todo, mamá","La familia es donde comienza el amor","Sigue tus sueños sin miedo"],
  "fr": ["Chaque visage porte mille histoires","Tu es ma maison et ma lumière","Merci pour tout, maman","La famille est là où commence l’amour","Suis tes rêves sans peur"],
  "ko": ["모든 얼굴에는 천 개의 이야기가 있다","당신은 나의 집이자 나의 빛입니다","엄마, 모든 것에 감사해요","가족은 사랑이 시작되는 곳","두려움 없이 꿈을 따라가세요"],
  "ru": ["Каждое лицо хранит тысячу историй","Ты мой дом и мой свет","Спасибо за всё, мама","Семья там, где начинается любовь","Следуй за своей мечтой без страха"],
};
export const PHRASES = BOOK.en;
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/** The translations of a known line, or null when it has to be translated. */
export function known(text: string, source: string): Record<string, string> | null {
  const i = (BOOK[source] ?? []).findIndex((p) => plain(p) === plain(text));
  return i < 0 ? null : Object.fromEntries(Object.entries(BOOK).map(([k, v]) => [k, v[i]]));
}
