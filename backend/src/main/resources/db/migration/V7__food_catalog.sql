CREATE TABLE food_catalog (
    fdc_id bigint PRIMARY KEY,
    name varchar(180) NOT NULL,
    preparation varchar(80) NOT NULL,
    search_terms varchar(200) NOT NULL,
    kcal_per100 numeric(7,2),
    protein_per100 numeric(7,2),
    carbs_per100 numeric(7,2),
    fat_per100 numeric(7,2),
    source_revision varchar(80) NOT NULL
);

INSERT INTO food_catalog VALUES
    (2708408, 'White rice', 'Cooked, no added fat', 'rice chawal bhat', 129, 2.67, 27.99, 0.28, 'USDA FNDDS 2021-2023'),
    (172421, 'Plain lentils', 'Boiled, without salt', 'dal lentils masoor', 116, 9.02, 20.1, 0.38, 'USDA SR Legacy 2018'),
    (173757, 'Chickpeas', 'Boiled, without salt', 'chana chickpeas bengal gram', 164, 8.86, 27.4, 2.59, 'USDA SR Legacy 2018'),
    (171844, 'Plain chapati or roti', 'Commercially prepared', 'chapati roti phulka bread', 297, 11.2, 46.4, 7.45, 'USDA SR Legacy 2018'),
    (2709631, 'Palak paneer', 'Survey reference recipe', 'palak paneer spinach', 101, 5.42, 4.28, 7.02, 'USDA FNDDS 2021-2023'),
    (2708346, 'Idli', 'Survey reference recipe', 'idli steamed rice cake', 128, 6.36, 24.98, 0.35, 'USDA FNDDS 2021-2023');
