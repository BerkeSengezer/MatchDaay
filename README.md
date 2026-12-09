# MatchDay

Node.js 24 gerektirir. Proje klasöründe çalıştırın:

```sh
npm ci
npm start
```

Uygulamayı [localhost:3000](http://localhost:3000) üzerinden açın.
Varsayılan yerel veritabanı `matchday.sqlite` Git tarafından izlenmez.

Kayıt olduktan sonra maç oluşturabilir, davet kodunu kopyalayabilir ve başka
bir hesapla maça katılabilirsiniz. Bir maçta ilk 14 oyuncu onaylı kadroya
girer. Organizatör, onaylı bir oyuncuyu çıkarırken bir yedek seçebilir.
Oyuncu kendi ayrıldığında bekleme sırasındaki ilk oyuncu kadroya geçer.

Maç ayrıntısındaki `participants` listesi oyuncunun `id`, `name`,
`primaryPosition`, `secondaryPosition` ve `status` alanlarını taşır.
Saha entegrasyonu için `confirmed` oyuncuları kullanın.

## Saha ve son kadro

Organizatör, onaylı oyuncuları boş saha pozisyonlarına atayabilir. Bir
oyuncu maç kadrosundan ayrılırsa saha pozisyonu boşalır. Maç
tamamlanınca oynanan takım ve pozisyonlar `final_lineup` tablosunda
saklanır; tamamlanmış maçın sahası artık düzenlenemez.
