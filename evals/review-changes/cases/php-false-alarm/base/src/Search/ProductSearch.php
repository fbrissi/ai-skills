<?php

declare(strict_types=1);

namespace App\Search;

use PDO;

final class ProductSearch
{
    public function __construct(private readonly PDO $connection)
    {
    }

    /** @return list<array{name: string, price: string}> */
    public function byName(string $term): array
    {
        $statement = $this->connection->prepare('SELECT name, price FROM products WHERE strpos(lower(name), lower(:term)) > 0 ORDER BY name LIMIT 50');
        $statement->execute(['term' => $term]);

        return $statement->fetchAll(PDO::FETCH_ASSOC);
    }
}
