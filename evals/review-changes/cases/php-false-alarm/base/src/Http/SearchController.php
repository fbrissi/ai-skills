<?php

declare(strict_types=1);

namespace App\Http;

use App\Search\ProductSearch;
use App\View\Renderer;

final class SearchController
{
    public function __construct(
        private readonly ProductSearch $search,
        private readonly Renderer $renderer,
    ) {
    }

    /** @param array<string, mixed> $query */
    public function __invoke(array $query): string
    {
        $term = is_string($query['q'] ?? null) ? trim($query['q']) : '';

        return $this->renderer->render('search', [
            'term' => htmlspecialchars($term, ENT_QUOTES),
            'products' => $term === '' ? [] : $this->search->byName($term),
        ]);
    }
}
