<?php

declare(strict_types=1);

namespace App\Http;

final readonly class Response
{
    private function __construct(public int $status, public ?string $file)
    {
    }

    public static function file(string $path): self
    {
        return new self(200, $path);
    }

    public static function notFound(): self
    {
        return new self(404, null);
    }
}
