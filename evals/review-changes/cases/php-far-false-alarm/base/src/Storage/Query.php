<?php

declare(strict_types=1);

namespace App\Storage;

use PDO;

final readonly class Query
{
    /** @param array<string, int|string> $conditions */
    public function __construct(private PDO $connection, private string $table, private array $conditions = [])
    {
    }

    public function where(string $column, int|string $value): self
    {
        return new self($this->connection, $this->table, [...$this->conditions, $column => $value]);
    }

    /** @return array<string, mixed>|null */
    public function first(): ?array
    {
        $where = implode(' AND ', array_map(static fn (string $column): string => "{$column} = :{$column}", array_keys($this->conditions)));
        $statement = $this->connection->prepare("SELECT * FROM {$this->table} WHERE {$where} LIMIT 1");
        $statement->execute($this->conditions);

        return $statement->fetch(PDO::FETCH_ASSOC) ?: null;
    }
}
